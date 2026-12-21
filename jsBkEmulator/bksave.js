/*
 by Claude 21.12.2026

 bksave.js  -  Save / Load of the active state of the BK emulator    (upd-21.12.26)

 The state file has the extension .bksave, its bytes are described in bksave.txt .

 Everything about the file format is here. The emulator classes have only small
 saveState() / loadState() accessors (marked upd-21.12.26), because their variables
 are private. This file is called from:

   bk.htm      - the "Save" / "Load" links: download_bksave(), upload_bksave()
   DBG.js      - the same links in the debug window
   BK_MAIN.js  - _gotFile(): a dropped / browsed / URL .bksave file -> LoadFromImage()
   BaseBK001x  - base.SaveToImage(), base.LoadFromImage() (the names as in UKNC)

 Public:
   SaveToImage( opts )          -> Uint8Array, the content of a .bksave file
                                   opts.hdd = false : do not put the HDD image (C:) in
   LoadFromImage( bytes, name ) -> true / false. Nothing is changed in the emulator
                                   if the file is broken (it is checked completely first).
   download_bksave()            - make the file and download it
   upload_bksave()              - choose a .bksave file and load it
   BKSAVE.info( bytes )         - a text about a file (for the console)

 The file is a header, then chunks [tag, lengths, method, data], and every chunk may be
 packed with a simple RLE. Unknown chunks are skipped, so the format can grow.
*/

var BKSAVE = (function () {

var VERSION = 1;
var MAGIC = [0x89, 0x42, 0x4B, 0x53, 0x0D, 0x0A, 0x1A, 0x0A];	// \x89 B K S \r \n ^Z \n
var HDR = 32;		// file header size
var CHDR = 16;		// chunk header size
var TRACKW = 3125;	// words in a raw floppy track (FloppyDisk.js: W = 6250/2)

var LIMIT_RAW = 1 << 29;		// 512 MB, sanity limit of one chunk

var self = {
	version: VERSION,
	lastError: "",
	lastName: "",
	applyHost: true		// false: do not touch the sound switch, joystick option, game notes on load
};

/*--------------------------------------------------------------------
  Little helpers: writer, reader, UTF-8, CRC32
--------------------------------------------------------------------*/

function Wr(cap) {
	this.b = new Uint8Array(cap || 1024);
	this.n = 0;
	this.dv = new DataView(this.b.buffer);
}
Wr.prototype.need = function (k) {
	var t = this.n + k;
	if (t > this.b.length) {
		var m = this.b.length * 2;
		if (m < t) m = t;
		var nb = new Uint8Array(m);
		nb.set(this.b.subarray(0, this.n));
		this.b = nb;
		this.dv = new DataView(nb.buffer);
	}
};
Wr.prototype.u8 = function (v) { this.need(1); this.b[this.n++] = v & 255; };
Wr.prototype.u16 = function (v) { this.need(2); this.dv.setUint16(this.n, v & 0xFFFF, true); this.n += 2; };
Wr.prototype.i16 = function (v) { this.need(2); this.dv.setInt16(this.n, v << 16 >> 16, true); this.n += 2; };
Wr.prototype.u32 = function (v) { this.need(4); this.dv.setUint32(this.n, v >>> 0, true); this.n += 4; };
Wr.prototype.i32 = function (v) { this.need(4); this.dv.setInt32(this.n, v | 0, true); this.n += 4; };
Wr.prototype.f64 = function (v) { this.need(8); this.dv.setFloat64(this.n, +v || 0, true); this.n += 8; };
Wr.prototype.bytes = function (a, len) {
	if (len === undefined) len = a.length;
	this.need(len);
	if (a instanceof Uint8Array) this.b.set(a.subarray(0, len), this.n);
	else for (var i = 0; i < len; i++) this.b[this.n + i] = a[i] & 255;
	this.n += len;
};
Wr.prototype.str = function (s) {			// u16 length + UTF-8
	var u = utf8(s);
	if (u.length > 65535) u = u.subarray(0, 65535);
	this.u16(u.length);
	this.bytes(u);
};
Wr.prototype.out = function () { return this.b.subarray(0, this.n); };

function Rd(b) {
	this.b = b;
	this.n = 0;
	this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
}
Rd.prototype.chk = function (k) {
	if (k < 0 || this.n + k > this.b.length) throw new Error("the data is truncated");
};
Rd.prototype.u8 = function () { this.chk(1); return this.b[this.n++]; };
Rd.prototype.u16 = function () { this.chk(2); var v = this.dv.getUint16(this.n, true); this.n += 2; return v; };
Rd.prototype.i16 = function () { this.chk(2); var v = this.dv.getInt16(this.n, true); this.n += 2; return v; };
Rd.prototype.u32 = function () { this.chk(4); var v = this.dv.getUint32(this.n, true); this.n += 4; return v; };
Rd.prototype.i32 = function () { this.chk(4); var v = this.dv.getInt32(this.n, true); this.n += 4; return v; };
Rd.prototype.f64 = function () { this.chk(8); var v = this.dv.getFloat64(this.n, true); this.n += 8; return v; };
Rd.prototype.bytes = function (k) {
	this.chk(k);
	var a = this.b.slice(this.n, this.n + k);
	this.n += k;
	return a;
};
Rd.prototype.str = function () { return unutf8(this.bytes(this.u16())); };
Rd.prototype.skip = function (k) { this.chk(k); this.n += k; };

function utf8(s) {
	s = String(s == null ? "" : s);
	var o = [], i, c, d;
	for (i = 0; i < s.length; i++) {
		c = s.charCodeAt(i);
		if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
			d = s.charCodeAt(i + 1);
			if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
		}
		if (c < 128) o.push(c);
		else if (c < 2048) o.push(192 | (c >> 6), 128 | (c & 63));
		else if (c < 65536) o.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
		else o.push(240 | (c >> 18), 128 | ((c >> 12) & 63), 128 | ((c >> 6) & 63), 128 | (c & 63));
	}
	return new Uint8Array(o);
}

function unutf8(u) {
	var s = "", i = 0, c;
	while (i < u.length) {
		c = u[i++];
		if (c >= 240) c = ((c & 7) << 18) | ((u[i++] & 63) << 12) | ((u[i++] & 63) << 6) | (u[i++] & 63);
		else if (c >= 224) c = ((c & 15) << 12) | ((u[i++] & 63) << 6) | (u[i++] & 63);
		else if (c >= 192) c = ((c & 31) << 6) | (u[i++] & 63);
		if (c >= 0x10000) { c -= 0x10000; s += String.fromCharCode(0xD800 + (c >> 10), 0xDC00 + (c & 1023)); }
		else s += String.fromCharCode(c);
	}
	return s;
}

var CRC_T = null;
function crc32(b, from, to) {
	var i, k, c;
	if (!CRC_T) {
		CRC_T = new Uint32Array(256);
		for (i = 0; i < 256; i++) {
			c = i;
			for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
			CRC_T[i] = c >>> 0;
		}
	}
	c = 0xFFFFFFFF;
	for (i = from; i < to; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
	return (c ^ 0xFFFFFFFF) >>> 0;
}

/*--------------------------------------------------------------------
  RLE packer. Control byte c:
    00..7F      literal: the next (c+1) bytes
    80..BF  v   run of v, length (c & 3F) + 3            ( 3 .. 66 )
    C0..FF  l v run of v, length (((c & 3F)<<8) | l) + 67 ( 67 .. 16450 )
--------------------------------------------------------------------*/

function rlePack(src) {
	var n = src.length, out = new Uint8Array(n + (n >> 7) + 64), o = 0, i = 0, ls = -1;
	var j, b, r, k, e;

	function flush(upto) {
		while (ls < upto) {
			k = upto - ls; if (k > 128) k = 128;
			out[o++] = k - 1;
			for (e = ls + k; ls < e; ) out[o++] = src[ls++];
		}
		ls = -1;
	}

	while (i < n) {
		b = src[i];
		j = i + 1;
		while (j < n && src[j] === b && j - i < 16450) j++;
		r = j - i;
		if (r >= 3) {
			if (ls >= 0) flush(i);
			if (r <= 66) { out[o++] = 0x80 | (r - 3); }
			else { r -= 67; out[o++] = 0xC0 | (r >> 8); out[o++] = r & 255; r += 67; }
			out[o++] = b;
			i += r;
		}
		else {
			if (ls < 0) ls = i;
			i++;
		}
	}
	if (ls >= 0) flush(n);
	return out.subarray(0, o);
}

function rleUnpack(src, rawLen) {
	var out = new Uint8Array(rawLen), n = src.length, i = 0, o = 0, c, k, v;
	while (i < n) {
		c = src[i++];
		if (c < 0x80) {
			k = c + 1;
			if (i + k > n || o + k > rawLen) throw new Error("a packed chunk is broken");
			out.set(src.subarray(i, i + k), o);
			i += k; o += k;
		}
		else {
			if (c < 0xC0) { k = (c & 63) + 3; }
			else {
				if (i >= n) throw new Error("a packed chunk is broken");
				k = (((c & 63) << 8) | src[i++]) + 67;
			}
			if (i >= n || o + k > rawLen) throw new Error("a packed chunk is broken");
			v = src[i++];
			out.fill(v, o, o + k);
			o += k;
		}
	}
	if (o !== rawLen) throw new Error("a packed chunk has a wrong length");
	return out;
}

/*--------------------------------------------------------------------
  Access to the emulator globals (bk.htm), guarded, so the file can be tested alone
--------------------------------------------------------------------*/

function G(name) {			// a global variable by name, or undefined
	try { return (typeof window !== "undefined" ? window : globalThis)[name]; } catch (e) { }
	return undefined;
}
function el(id) {
	return (typeof document !== "undefined" ? document.getElementById(id) : null);
}
function flag(v) { return v ? 1 : 0; }

/*--------------------------------------------------------------------
  Chunk writers   (the byte layouts are in bksave.txt)
--------------------------------------------------------------------*/

function encMACH(S) {
	var b = S.base, w = new Wr(256), i;
	w.u8(flag(b.is11M)); w.u8(S.SMK); w.u8(b.videoMode);
	w.u8(flag(b.dsks) | (flag(b.hdds) << 1) | (flag(b.smkCREnabled) << 2) | (flag(b.disableSlot100) << 3));
	w.u16(b.syswritereg); w.u16(b.iowritereg); w.u16(b.ioreadreg);
	w.u16(b.scrollReg); w.u16(b.paletteReg); w.u16(b.sysmmapreg); w.u16(b.oldSMKCR);
	w.u16(b.rom160length); w.u16(b.page160length);
	w.u8(b.synth_guess); w.u8(0);
	w.u32(b.mmapReadable); w.u32(b.mmapWriteable); w.u32(b.mmapSpecial);
	for (i = 0; i < 8; i++) w.u32(b.mmap[i]);
	for (i = 0; i < 8; i++) w.u8(b.mmapR[i]);
	for (i = 0; i < 8; i++) w.u8(b.mmapW[i]);
	for (i = 0; i < 32; i++) w.u32(b.mMap[i]);
	w.u8(b.plugins.length);
	for (i = 0; i < b.plugins.length; i++) w.u8(b.plugins[i]);
	return w.out();
}

function encCPU(c) {
	var w = new Wr(32), i;
	for (i = 0; i < 8; i++) w.u16(c.regs[i]);
	w.u16(c.psw); w.u8(c.state); w.u8(flag(c.gotIrq)); w.u16(c.intvector); w.u16(0);
	w.f64(c.cycles);
	return w.out();
}

function encMEM(m) {
	var n = m.length, w = new Wr(8 + n * 2), i, p, v, b;
	w.u32(n); w.u32(0);
	w.need(n * 2);
	b = w.b; p = w.n;
	for (i = 0; i < n; i++) { v = m[i] | 0; b[p++] = v & 255; b[p++] = (v >> 8) & 255; }
	w.n = p;
	return w.out();
}

function encTIMR(t) {
	var w = new Wr(18);
	w.u16(t.start); w.u16(t.count); w.u16(t.config); w.u32(t.period); w.f64(t.cycles);
	return w.out();
}

function encKBD(S) {
	var k = S.base.keyboard, m = S.keymap, w = new Wr(8);
	w.u16(k.keycode); w.u16(k.status); w.u8(flag(k.keyDown));
	w.u8(flag(m.rus)); w.u8(flag(m.capsLocked)); w.u8(S.base.joystick);
	return w.out();
}

function encSND(S) {
	var r = S.base.srend, a = S.base.synth, w = new Wr(160), i;
	w.f64(r.cycles); w.f64(r.ofs); w.f64(r.xAcc); w.f64(r.val); w.f64(r.bitVal);
	w.f64(r.covoxVal); w.f64(r.synthVal); w.u8(flag(r.covox)); w.u8(flag(r.dirty)); w.u16(0);
	for (i = 0; i < 16; i++) w.u8(a.regs[i]);
	w.i16(a.R);
	for (i = 0; i < 3; i++) w.u16(a.tones[i]);
	for (i = 0; i < 3; i++) w.i32(a.toneCntrs[i]);
	for (i = 0; i < 3; i++) w.u8(a.toneToggles[i]);
	w.u8(flag(a.st));
	w.u32(a.ePeriod); w.i32(a.eCntr); w.i32(a.e); w.i32(a.ne); w.u32(a.nSR);
	w.i32(a.nPeriod); w.i32(a.nCntr); w.i32(a.mix);
	for (i = 0; i < 3; i++) w.i32(a.U[i]);
	w.i32(a.xSubPos); w.i32(a.cy16);
	return w.out();
}

// "AYB ": the AY chips 1 and 2 of the AYBank (chip 0 is in "SND "), see bksave.txt 4.6b
function wrAY(w, a) {
	var i;
	for (i = 0; i < 16; i++) w.u8(a.regs[i]);
	w.i16(a.R);
	for (i = 0; i < 3; i++) w.u16(a.tones[i]);
	for (i = 0; i < 3; i++) w.i32(a.toneCntrs[i]);
	for (i = 0; i < 3; i++) w.u8(a.toneToggles[i]);
	w.u8(flag(a.st));
	w.u32(a.ePeriod); w.i32(a.eCntr); w.i32(a.e); w.i32(a.ne); w.u32(a.nSR);
	w.i32(a.nPeriod); w.i32(a.nCntr); w.i32(a.mix);
	for (i = 0; i < 3; i++) w.i32(a.U[i]);
	w.i32(a.xSubPos); w.i32(a.cy16);
}
function rdAY(r) {
	var a = { regs: [], tones: [], toneCntrs: [], toneToggles: [], U: [] }, i;
	for (i = 0; i < 16; i++) a.regs.push(r.u8());
	a.R = r.i16();
	for (i = 0; i < 3; i++) a.tones.push(r.u16());
	for (i = 0; i < 3; i++) a.toneCntrs.push(r.i32());
	for (i = 0; i < 3; i++) a.toneToggles.push(r.u8());
	a.st = !!r.u8();
	a.ePeriod = r.u32(); a.eCntr = r.i32(); a.e = r.i32(); a.ne = r.i32(); a.nSR = r.u32();
	a.nPeriod = r.i32(); a.nCntr = r.i32(); a.mix = r.i32();
	for (i = 0; i < 3; i++) a.U.push(r.i32());
	a.xSubPos = r.i32(); a.cy16 = r.i32();
	return a;
}
function encAYB(b) {
	var w = new Wr(256), i, n = b.chips.length + 1;
	w.u8(n); w.u8(b.cur); w.u8(flag(b.turbo)); w.u8(flag(b.armed));
	for (i = 0; i < n; i++) w.u8(flag(b.used[i]));
	for (i = 0; i < n; i++) w.u8(b.idx[i] & 255);
	for (i = 0; i < b.chips.length; i++) wrAY(w, b.chips[i]);
	return w.out();
}
function decAYB(u) {
	var r = new Rd(u), b = { used: [], idx: [], chips: [] }, i, n = r.u8();
	b.cur = r.u8(); b.turbo = !!r.u8(); b.armed = !!r.u8();
	for (i = 0; i < n; i++) b.used.push(!!r.u8());
	for (i = 0; i < n; i++) b.idx.push(r.u8());
	for (i = 1; i < n; i++) b.chips.push(rdAY(r));
	return b;
}

function encFDC(f) {
	var w = new Wr(8);
	w.u16(f.controlReg); w.u8(flag(f.seekingMarker)); w.u8(flag(f.diskEnabled));
	w.u8(flag(f.isReadable)); w.u8(flag(f.fstSmk));
	w.u8(f.drive < 0 ? 255 : f.drive); w.u8(f.drives.length);
	return w.out();
}

function encFDD(d) {
	var w = new Wr(26000 + 64 + d.image.length), i, h, img = d.image, L = img.length;
	w.u8(flag(d.readOnly)); w.u8(img instanceof Uint8Array ? 0 : 1);
	w.u8(flag(d.trackDirty) | (flag(d.wordChanged) << 1) | (flag(d.isWriting) << 2) |
		(flag(d.writingMarker) << 3) | (flag(d.gotWrite) << 4));
	w.u8(d.lastHead);
	w.u16(d.track); w.u16(d.P); w.u16(d.period); w.u16(0);
	w.u32(d.writeData); w.f64(d.cycles); w.u32(L);
	w.str(d.name); w.str(d.id);
	for (h = 0; h < 2; h++) for (i = 0; i < TRACKW; i++) w.u32(d.raw[h][i] | 0);
	w.bytes(img, L);
	return w.out();
}

function encHDC(c, withImage) {
	var w = new Wr(700), q = c.hdd, i;
	w.u8(flag(c.mounted)); w.u8(q ? 1 : 0); w.u8(q && withImage ? 1 : 0); w.u8(c.drive_selected);
	w.u16(c.ideError); w.u16(c.ideTrkHigh); w.u16(c.ideTrkLow); w.u16(c.ideDevHead);
	w.u16(c.ideSector); w.u16(c.ideCount); w.u16(c.ideFeatures); w.u16(c.ideStatus);
	w.u32(c.cylinders); w.u16(c.heads); w.u16(c.sectors); w.u16(c.firstDataSector); w.u16(0);
	if (q) {
		w.u32(q.tracks); w.u32(q.heads); w.u32(q.sectors); w.u32(q.stTotal);
		w.u32(q.totalSectors); w.u32(q.sector); w.u32(q.offset); w.i32(q.sectorsLeft);
		w.u8(q.state); w.u8(0); w.u16(0);
		w.u32(q.image.length);
		for (i = 0; i < 512; i++) w.u8(q.rw[i]);
		w.str(q.name);
	}
	return w.out();
}

function encTAPE(t) {
	var L = t.bytes.length, nm = utf8(t.filename), w = new Wr(64 + L + nm.length);
	if (nm.length > 65535) nm = nm.subarray(0, 65535);
	w.u8(flag(t.prep)); w.u8(flag(t.wr)); w.u16(nm.length); w.u32(L);
	w.bytes(nm);
	w.bytes(t.bytes, L);
	return w.out();
}

function encHOST(h) {
	var w = new Wr(512);
	w.u8(h.soundOn); w.u8(h.overJoystick);
	w.u8(h.ck); w.u8(h.isM); w.u8(h.rst); w.u8(h.bkmode); w.u8(h.reset);
	w.u8((h.gameF == null ? 1 : 0) | (h.gameF2 == null ? 2 : 0) | (h.gameName == null ? 4 : 0));
	w.u32(h.gameFlags);
	w.str(h.soundcard); w.str(h.sound_sv); w.str(h.sound_last);
	w.str(h.gameF); w.str(h.gameF2); w.str(h.gameName); w.str(h.gameAdv);
	w.str(h.userspeed); w.str(h.usercolor);
	return w.out();
}

/*--------------------------------------------------------------------
  Chunk readers: bytes -> objects of the same shape as saveState() gives
--------------------------------------------------------------------*/

function decMACH(u) {
	var r = new Rd(u), b = {}, i, f, n, p;
	b.is11M = !!r.u8(); b.SMK = r.u8() ? 1 : 0; b.videoMode = r.u8();
	if (b.videoMode > 2) throw new Error("wrong video mode");
	f = r.u8();
	b.dsks = !!(f & 1); b.hdds = !!(f & 2); b.smkCREnabled = !!(f & 4); b.disableSlot100 = !!(f & 8);
	b.syswritereg = r.u16(); b.iowritereg = r.u16(); b.ioreadreg = r.u16();
	b.scrollReg = r.u16(); b.paletteReg = r.u16(); b.sysmmapreg = r.u16(); b.oldSMKCR = r.u16();
	b.rom160length = r.u16(); b.page160length = r.u16();
	b.synth_guess = r.u8(); r.u8();
	b.mmapReadable = r.u32(); b.mmapWriteable = r.u32(); b.mmapSpecial = r.u32();
	b.mmap = []; b.mmapR = []; b.mmapW = []; b.mMap = [];
	for (i = 0; i < 8; i++) b.mmap.push(r.u32());
	for (i = 0; i < 8; i++) b.mmapR.push(r.u8());
	for (i = 0; i < 8; i++) b.mmapW.push(r.u8());
	for (i = 0; i < 32; i++) b.mMap.push(r.u32());
	n = r.u8();
	b.plugins = [];
	for (i = 0; i < n; i++) {
		p = r.u8();
		if (p < 1 || p > 6) throw new Error("unknown device in the device list");
		b.plugins.push(p);
	}
	return b;
}

function decCPU(u) {
	var r = new Rd(u), c = { regs: [] }, i;
	for (i = 0; i < 8; i++) c.regs.push(r.u16());
	c.psw = r.u16(); c.state = r.u8(); c.gotIrq = !!r.u8(); c.intvector = r.u16(); r.u16();
	c.cycles = r.f64();
	if (c.state > 4) throw new Error("wrong CPU state");
	if (!(c.cycles >= 0) || c.cycles > 1e15) throw new Error("wrong CPU cycles");
	return c;
}

function decMEM(u) {
	var r = new Rd(u), n = r.u32(), i, p;
	r.u32();
	if (n > 4194304 || r.n + n * 2 > u.length) throw new Error("wrong memory size");
	var m = new Uint16Array(n);
	p = r.n;
	for (i = 0; i < n; i++, p += 2) m[i] = u[p] | (u[p + 1] << 8);
	return m;
}

function decTIMR(u) {
	var r = new Rd(u), t = {};
	t.start = r.u16(); t.count = r.u16(); t.config = r.u16(); t.period = r.u32(); t.cycles = r.f64();
	if (t.period < 1) throw new Error("wrong timer period");
	return t;
}

function decKBD(u) {
	var r = new Rd(u), k = {}, m = {};
	k.keycode = r.u16(); k.status = r.u16(); k.keyDown = !!r.u8();
	m.rus = !!r.u8(); m.capsLocked = !!r.u8();
	return { keyboard: k, keymap: m, joystick: r.u8() };
}

function decSND(u) {
	var r = new Rd(u), s = {}, a = { regs: [], tones: [], toneCntrs: [], toneToggles: [], U: [] }, i;
	s.cycles = r.f64(); s.ofs = r.f64(); s.xAcc = r.f64(); s.val = r.f64(); s.bitVal = r.f64();
	s.covoxVal = r.f64(); s.synthVal = r.f64(); s.covox = !!r.u8(); s.dirty = !!r.u8(); r.u16();
	for (i = 0; i < 16; i++) a.regs.push(r.u8());
	a.R = r.i16();
	for (i = 0; i < 3; i++) a.tones.push(r.u16());
	for (i = 0; i < 3; i++) a.toneCntrs.push(r.i32());
	for (i = 0; i < 3; i++) a.toneToggles.push(r.u8());
	a.st = !!r.u8();
	a.ePeriod = r.u32(); a.eCntr = r.i32(); a.e = r.i32(); a.ne = r.i32(); a.nSR = r.u32();
	a.nPeriod = r.i32(); a.nCntr = r.i32(); a.mix = r.i32();
	for (i = 0; i < 3; i++) a.U.push(r.i32());
	a.xSubPos = r.i32(); a.cy16 = r.i32();
	return { srend: s, synth: a };
}

function decFDC(u) {
	var r = new Rd(u), f = {}, d;
	f.controlReg = r.u16(); f.seekingMarker = !!r.u8(); f.diskEnabled = !!r.u8();
	f.isReadable = !!r.u8(); f.fstSmk = !!r.u8();
	d = r.u8(); f.drive = (d === 255 ? -1 : d);
	f.count = r.u8();
	if (f.count > 2) throw new Error("too many floppy drives");
	f.drives = [];
	return f;
}

function decFDD(u) {
	var r = new Rd(u), d = {}, f, L, i, h, img;
	d.readOnly = !!r.u8(); var type = r.u8(); f = r.u8(); d.lastHead = r.u8();
	d.trackDirty = !!(f & 1); d.wordChanged = !!(f & 2); d.isWriting = !!(f & 4);
	d.writingMarker = !!(f & 8); d.gotWrite = !!(f & 16);
	d.track = r.u16(); d.P = r.u16(); d.period = r.u16(); r.u16();
	d.writeData = r.u32(); d.cycles = r.f64(); L = r.u32();
	d.name = r.str(); d.id = r.str();
	if (d.track > 82 || d.P >= TRACKW || d.period < 1 || L > (1 << 26)) throw new Error("wrong floppy drive data");
	d.raw = [[], []];
	for (h = 0; h < 2; h++) for (i = 0; i < TRACKW; i++) d.raw[h].push(r.u32());
	img = r.bytes(L);				// a Uint8Array copy
	if (type === 1) img = Array.prototype.slice.call(img);	// it was a plain Array
	d.image = img;
	return d;
}

function decHDC(u) {
	var r = new Rd(u), c = {}, q, i, has, inc;
	c.mounted = !!r.u8(); has = r.u8(); inc = r.u8(); c.drive_selected = r.u8();
	c.ideError = r.u16(); c.ideTrkHigh = r.u16(); c.ideTrkLow = r.u16(); c.ideDevHead = r.u16();
	c.ideSector = r.u16(); c.ideCount = r.u16(); c.ideFeatures = r.u16(); c.ideStatus = r.u16();
	c.cylinders = r.u32(); c.heads = r.u16(); c.sectors = r.u16(); c.firstDataSector = r.u16(); r.u16();
	c.hdd = null;
	c.imageIncluded = !!inc;
	if (has) {
		q = {};
		q.tracks = r.u32(); q.heads = r.u32(); q.sectors = r.u32(); q.stTotal = r.u32();
		q.totalSectors = r.u32(); q.sector = r.u32(); q.offset = r.u32(); q.sectorsLeft = r.i32();
		q.state = r.u8(); r.u8(); r.u16();
		q.imageLength = r.u32();
		q.rw = r.bytes(512);
		q.name = r.str();
		q.image = null;				// comes from the HDDI chunk
		if (q.state > 3 || q.offset > 512) throw new Error("wrong HDD data");
		c.hdd = q;
	}
	return c;
}

function decTAPE(u) {
	var r = new Rd(u), t = {}, nl, L;
	t.prep = !!r.u8(); t.wr = !!r.u8(); nl = r.u16(); L = r.u32();
	t.filename = unutf8(r.bytes(nl));
	t.bytes = r.bytes(L);
	return t;
}

function decHOST(u) {
	var r = new Rd(u), h = {}, nl;
	h.soundOn = r.u8(); h.overJoystick = r.u8();
	h.ck = r.u8(); h.isM = r.u8(); h.rst = r.u8(); h.bkmode = r.u8(); h.reset = r.u8();
	nl = r.u8();
	h.gameFlags = r.u32();
	h.soundcard = r.str(); h.sound_sv = r.str(); h.sound_last = r.str();
	h.gameF = r.str(); h.gameF2 = r.str(); h.gameName = r.str(); h.gameAdv = r.str();
	h.userspeed = ""; h.usercolor = "";
	if (r.n < u.length) { h.userspeed = r.str(); h.usercolor = r.str(); }	// absent in a file without them
	if (nl & 1) h.gameF = null;
	if (nl & 2) h.gameF2 = null;
	if (nl & 4) h.gameName = null;
	return h;
}

/*--------------------------------------------------------------------
  The host side (not the machine): sound switch, joystick option, game notes
--------------------------------------------------------------------*/

function hostGet() {
	var h = {}, bp = G("boot_parms") || {}, g = G("GAME") || {}, e;
	h.soundOn = flag(G("soundOn"));
	h.overJoystick = flag(G("overJoystick"));
	e = el("soundcard");
	h.soundcard = e ? String(e.value) : "";
	h.sound_sv = String(G("sound_sv") || "none");
	h.sound_last = String(G("sound_last") || "1t");
	h.ck = bp.ck | 0; h.isM = bp.isM | 0; h.rst = bp.rst | 0; h.bkmode = bp.bkmode | 0; h.reset = bp.reset | 0;
	h.gameF = (g.f == null ? null : String(g.f));
	h.gameF2 = (g.f2 == null ? null : String(g.f2));
	h.gameName = (g.name == null ? null : String(g.name));
	h.gameAdv = String(g.adv || "");
	h.gameFlags = g.flags | 0;
	e = el("userspeed"); h.userspeed = e ? String(e.value) : "";		// the selected speed
	e = el("usercolor"); h.usercolor = e ? String(e.value) : "";		// the selected colour option
	return h;
}

function hostSet(h) {
	var e, bp = G("boot_parms"), g = G("GAME");
	window_set("soundOn", h.soundOn);
	window_set("overJoystick", h.overJoystick);
	window_set("sound_sv", h.sound_sv);
	window_set("sound_last", h.sound_last);
	e = el("overjoyst"); if (e) e.checked = !!h.overJoystick;
	e = el("soundcard");
	if (e && h.soundOn && h.soundcard.length) {
		for (var i = 0; i < e.options.length; i++) if (e.options[i].value == h.soundcard) { e.value = h.soundcard; break; }
	}
	selectOpt("usercolor", h.usercolor, "userColor");		// the colour option of the page
	selectOpt("userspeed", h.userspeed, "userSpeed");		// the speed, the best one for this program
	if (bp) { bp.ck = h.ck; bp.isM = h.isM; bp.rst = h.rst; bp.bkmode = h.bkmode; bp.reset = h.reset; }
	if (g) { g.f = h.gameF; g.f2 = h.gameF2; g.name = h.gameName; g.adv = h.gameAdv; g.flags = h.gameFlags; }
}

function selectOpt(id, val, applyFn) {		// choose an option of a <select> and run the page's handler
	var e = el(id), f = G(applyFn);
	if (!e || !val.length) return;
	for (var i = 0; i < e.options.length; i++) {
		if (e.options[i].value == val) {
			e.value = val;
			if (typeof f === "function") { try { f(); } catch (x) { } }
			return;
		}
	}
}

function window_set(name, v) {			// set a global (var of bk.htm)
	(typeof window !== "undefined" ? window : globalThis)[name] = v;
}

/*--------------------------------------------------------------------
  Make the image
--------------------------------------------------------------------*/

function collect() {
	var S = {};
	S.SMK = flag(G("SMK"));
	S.base = G("base").saveState();
	S.cpu = G("cpu").saveState();
	S.fdc = G("fdc").saveState();
	S.hdc = G("hdc").saveState();
	S.keymap = G("keymap").saveState();
	S.host = hostGet();
	return S;
}

function tag(s) { return [s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)]; }

self.SaveToImage = function (opts) {
	opts = opts || {};
	var S = collect(), list = [], i;

	list.push(["MACH", encMACH(S)]);
	list.push(["CPU ", encCPU(S.cpu)]);
	list.push(["MEM ", encMEM(S.base.memory)]);
	list.push(["TIMR", encTIMR(S.base.timer)]);
	list.push(["KBD ", encKBD(S)]);
	list.push(["SND ", encSND(S)]);
	if (S.base.synth.bank) list.push(["AYB ", encAYB(S.base.synth.bank)]);
	list.push(["FDC ", encFDC(S.fdc)]);
	for (i = 0; i < S.fdc.drives.length; i++) list.push(["FDD" + i, encFDD(S.fdc.drives[i])]);
	var withHdd = (opts.hdd !== false);
	list.push(["HDC ", encHDC(S.hdc, withHdd)]);
	if (S.hdc.hdd && withHdd) list.push(["HDDI", S.hdc.hdd.image instanceof Uint8Array ? S.hdc.hdd.image : new Uint8Array(S.hdc.hdd.image)]);
	list.push(["TAPE", encTAPE(S.base.tape)]);
	list.push(["HOST", encHOST(S.host)]);

	// pack the chunks
	var parts = [], total = HDR, k, raw, pk, method, hb;
	for (i = 0; i < list.length; i++) {
		raw = list[i][1];
		method = 0; pk = raw;
		if (raw.length > 64) {
			k = rlePack(raw);
			if (k.length < raw.length) { pk = k; method = 1; }
		}
		hb = new Wr(CHDR);
		hb.bytes(tag(list[i][0])); hb.u32(pk.length); hb.u32(raw.length); hb.u8(method); hb.u8(0); hb.u16(0);
		parts.push(hb.out(), pk);
		total += CHDR + pk.length;
	}

	var F = new Uint8Array(total), dv = new DataView(F.buffer), p = HDR;
	for (i = 0; i < parts.length; i++) { F.set(parts[i], p); p += parts[i].length; }

	var now = (opts.time !== undefined ? opts.time : Math.floor(Date.now() / 1000));
	F.set(MAGIC, 0);
	dv.setUint16(8, VERSION, true);
	dv.setUint16(10, 0, true);							// flags
	dv.setUint32(12, total, true);
	dv.setUint32(16, crc32(F, HDR, total), true);
	dv.setUint16(20, list.length, true);
	F[22] = S.base.is11M ? 1 : 0;
	F[23] = flag(S.SMK) | (flag(S.base.dsks) << 1) | (flag(S.base.hdds) << 2);
	dv.setUint32(24, now >>> 0, true);
	dv.setUint32(28, 0, true);
	return F;
};

/*--------------------------------------------------------------------
  Read the image completely (nothing is changed in the emulator here)
--------------------------------------------------------------------*/

function parse(I8) {
	var F = (I8 instanceof Uint8Array ? I8 : new Uint8Array(I8)), i;
	if (F.length < HDR) throw new Error("it is not a .bksave file (too short)");
	for (i = 0; i < 8; i++) if (F[i] !== MAGIC[i]) throw new Error("it is not a .bksave file (the signature)");
	var dv = new DataView(F.buffer, F.byteOffset, F.byteLength);
	var ver = dv.getUint16(8, true);
	if (ver < 1 || ver > VERSION) throw new Error("the file version " + ver + " is not supported (this reads up to " + VERSION + ")");
	if (dv.getUint32(12, true) !== F.length) throw new Error("the file length is wrong (a damaged download?)");
	if (dv.getUint32(16, true) !== crc32(F, HDR, F.length)) throw new Error("the CRC32 is wrong, the file is damaged");

	var cnt = dv.getUint16(20, true), p = HDR, ch = {}, tg, st, rl, me, data, n;
	var head = { version: ver, is11M: F[22], flags: F[23], time: dv.getUint32(24, true), size: F.length, chunks: [] };
	for (n = 0; n < cnt; n++) {
		if (p + CHDR > F.length) throw new Error("the chunk table is truncated");
		tg = String.fromCharCode(F[p], F[p + 1], F[p + 2], F[p + 3]);
		st = dv.getUint32(p + 4, true); rl = dv.getUint32(p + 8, true); me = F[p + 12];
		p += CHDR;
		if (p + st > F.length) throw new Error("the chunk " + tg + " is truncated");
		if (rl > LIMIT_RAW) throw new Error("the chunk " + tg + " is too big");
		if (me === 0) { if (st !== rl) throw new Error("the chunk " + tg + " has wrong lengths"); data = F.subarray(p, p + st); }
		else if (me === 1) data = rleUnpack(F.subarray(p, p + st), rl);
		else { p += st; continue; }			// an unknown method: skip the chunk
		ch[tg] = data;
		head.chunks.push(tg + ":" + rl);
		p += st;
	}
	if (!ch["MACH"] || !ch["CPU "] || !ch["MEM "]) throw new Error("the file has no machine, CPU or memory chunk");

	var P = { head: head };
	P.base = decMACH(ch["MACH"]);
	P.SMK = P.base.SMK;
	P.cpu = decCPU(ch["CPU "]);
	P.base.memory = decMEM(ch["MEM "]);

	if (ch["TIMR"]) P.base.timer = decTIMR(ch["TIMR"]);
	else P.base.timer = { start: 4608, count: 65535, config: 65280, period: 128, cycles: P.cpu.cycles };
	if (ch["KBD "]) { var k = decKBD(ch["KBD "]); P.base.keyboard = k.keyboard; P.keymap = k.keymap; P.base.joystick = k.joystick; }
	else { P.base.keyboard = { keycode: 0, status: 64, keyDown: false }; P.keymap = { rus: false, capsLocked: false }; P.base.joystick = 0; }
	if (ch["SND "]) { var s = decSND(ch["SND "]); P.base.srend = s.srend; P.base.synth = s.synth; if (ch["AYB "]) P.base.synth.bank = decAYB(ch["AYB "]); }
	else {
		P.base.srend = { cycles: P.cpu.cycles, ofs: 0, xAcc: 0, val: -16, bitVal: -16, covoxVal: 0, synthVal: 0, covox: false, dirty: false };
		P.base.synth = { regs: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], R: -1, tones: [0,0,0], toneCntrs: [0,0,0], toneToggles: [0,0,0],
			ePeriod: 0, eCntr: 0, e: 0, ne: 0, st: false, nSR: 65535, nPeriod: 0, nCntr: 0, mix: 0, U: [0,0,0], xSubPos: 0, cy16: 0 };
	}

	if (ch["FDC "]) {
		P.fdc = decFDC(ch["FDC "]);
		for (i = 0; i < P.fdc.count; i++) {
			if (!ch["FDD" + i]) throw new Error("the floppy drive " + i + " chunk is missing");
			P.fdc.drives.push(decFDD(ch["FDD" + i]));
		}
	}
	else P.fdc = { controlReg: 0, seekingMarker: true, diskEnabled: false, isReadable: true, fstSmk: true, drive: -1, drives: [] };

	if (ch["HDC "]) {
		P.hdc = decHDC(ch["HDC "]);
		if (P.hdc.hdd && P.hdc.imageIncluded) {
			if (!ch["HDDI"] || ch["HDDI"].length !== P.hdc.hdd.imageLength) throw new Error("the HDD image chunk is missing or has a wrong length");
			P.hdc.hdd.image = new Uint8Array(ch["HDDI"]);		// a copy, the file buffer is not kept
		}
	}
	else P.hdc = null;

	P.base.tape = ch["TAPE"] ? decTAPE(ch["TAPE"]) : { prep: false, wr: false, filename: "", bytes: new Uint8Array(0) };
	P.host = ch["HOST"] ? decHOST(ch["HOST"]) : null;
	return P;
}

/*--------------------------------------------------------------------
  Put the state in the emulator
--------------------------------------------------------------------*/

var HINT = 'or drop a .COD .BIN .BKD .IMG .HDI .ROM .bksave file here, or zipped.';	// as in bk.htm

self.LoadFromImage = function (I8, name) {
	var P;
	self.lastError = "";
	try { P = parse(I8); }
	catch (e) {
		self.lastError = (e && e.message) ? e.message : String(e);
		if (typeof console !== "undefined") console.log("BKSAVE: " + self.lastError);
		if (typeof alert !== "undefined") alert("Cannot load " + (name || ".bksave") + ": " + self.lastError);
		return false;
	}

	var base = G("base"), cpu = G("cpu"), fdc = G("fdc"), hdc = G("hdc"), keymap = G("keymap");

	window_set("SMK", !!P.SMK);					// the memory handling depends on it
	fdc.loadState(P.fdc);
	var hddOk = false;
	if (P.hdc) hddOk = hdc.loadState(P.hdc);
	else hdc.loadState({ mounted: false, ideError: 1, ideTrkHigh: 0, ideTrkLow: 0, ideDevHead: 0, ideSector: 0, ideCount: 0,
				ideFeatures: 0, ideStatus: 0, cylinders: 0xFFFF, heads: 16, sectors: 255, firstDataSector: 1, drive_selected: 0, hdd: null });
	if (!hddOk) {					// no HDD image: the real controller can not be in the device list
		for (var i = 0; i < P.base.plugins.length; i++) if (P.base.plugins[i] === 6) P.base.plugins[i] = 5;
	}
	base.loadState(P.base);
	cpu.loadState(P.cpu);
	keymap.loadState(P.keymap);
	if (P.host && self.applyHost) hostSet(P.host);

	// what was going to happen after the old session is not for this state
	window_set("BK_autokeys", []);
	var oz = G("Oz"); if (oz) { oz.on = 0; oz.tk = 0; oz.fdd_c = 0; }
	window_set("LOADDSK", []);
	window_set("flag_timer_start_low", 0);

	self.lastName = name || "";
	refreshUI(P, name);
	return true;
};

function describe(P) {
	var h = P.head, s = (P.base.is11M ? "BK-0011M" : "BK-0010");
	if (P.SMK) s += " + SMK-512";
	var d = P.fdc.drives.length;
	if (d) s += ", floppies: " + P.fdc.drives.map(function (x) { return x.id + x.name; }).join(" ");
	if (P.hdc && P.hdc.hdd) s += ", HDD " + P.hdc.hdd.name + (P.hdc.imageIncluded ? "" : " (image not in file)");
	s += ", PC=" + ("000000" + P.cpu.regs[7].toString(8)).slice(-6);
	return s;
}

function refreshUI(P, name) {
	var e, d = G("dbg"), f = G("userLoop3sec");
	if (typeof f === "function") { try { f(); } catch (x) { } }	// disks list, video mode, sound checkboxes
	e = el("filesloaded");
	if (e && !P.fdc.drives.length && !(P.hdc && P.hdc.hdd) && !P.base.tape.filename.length) e.innerHTML = HINT;
	if (d && d.active) d.show();							// redraw the debug window
	toast("State loaded" + (name ? ": " + name : "") + "<br>" + describe(P) + "<br>saved " + stamp(P.head.time));
}

function stamp(t) {
	var d = new Date(t * 1000);
	function z(n) { return (n < 10 ? "0" : "") + n; }
	return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds());
}

self.info = function (I8) {
	var P = parse(I8);
	return describe(P) + "\nsaved " + stamp(P.head.time) + ", " + P.head.size + " bytes, chunks: " + P.head.chunks.join(" ");
};

/*--------------------------------------------------------------------
  Download / upload, a message on the screen
--------------------------------------------------------------------*/

function toast(html) {
	if (typeof document === "undefined" || !document.body) return;
	var t = el("bksave_toast");
	if (!t) {
		t = document.createElement("div");
		t.id = "bksave_toast";
		t.style.cssText = "position:fixed;left:12px;bottom:12px;max-width:420px;padding:8px 12px;" +
			"background:#184079;color:#fff;font:13px Arial,sans-serif;border-radius:5px;" +
			"opacity:0;transition:opacity .4s;z-index:99999;pointer-events:none;box-shadow:0 2px 8px #0008";
		document.body.appendChild(t);
	}
	t.innerHTML = html;
	t.style.opacity = "0.95";
	if (t._h) clearTimeout(t._h);
	t._h = setTimeout(function () { t.style.opacity = "0"; }, 4500);
}

function fileName() {
	var base = G("base"), fdc = G("fdc"), hdc = G("hdc"), n = "";
	var m = base.isM() ? "BK11M" : "BK10";
	if (G("SMK")) m += "-SMK";
	if (base.FakeTape.filename) n = base.FakeTape.filename;
	else if (fdc.drives.length) n = fdc.drives[0].imageName;
	else if (hdc.hdd) n = hdc.hdd.imageName;
	n = String(n || "").replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "_").substr(0, 24);
	var d = new Date();
	function z(v) { return (v < 10 ? "0" : "") + v; }
	var t = d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "-" + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
	return m + (n.length ? "_" + n : "") + "_" + t + ".bksave";
}

self.download = function () {
	var data = self.SaveToImage();
	var name = fileName();
	var file = new Blob([data], { type: "application/octet-stream" });
	var a = document.createElement("a");
	a.href = URL.createObjectURL(file);
	a.download = name;
	a.style.display = "none";
	document.body.appendChild(a);
	a.click();
	setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 3000);
	toast("State saved: " + name + "<br>" + Math.round(data.length / 1024) + " KB");
};

self.upload = function () {
	var inp = document.createElement("input");
	inp.type = "file";
	inp.accept = ".bksave";
	inp.style.display = "none";
	inp.onchange = function () {
		var f = inp.files && inp.files[0];
		if (f) {
			var q = new FileReader();
			q.onload = function (e) { self.LoadFromImage(new Uint8Array(e.target.result), f.name); };
			q.onerror = function () { alert("Error: cannot read file"); };
			q.readAsArrayBuffer(f);
		}
		document.body.removeChild(inp);
	};
	document.body.appendChild(inp);
	inp.click();
};

// for the tests: the pieces
self._t = { rlePack: rlePack, rleUnpack: rleUnpack, crc32: crc32, parse: parse, utf8: utf8, unutf8: unutf8 };

return self;
})();

/* The names for other files */

function SaveToImage(opts) { return BKSAVE.SaveToImage(opts); }
function LoadFromImage(I8, name) { return BKSAVE.LoadFromImage(I8, name); }
function download_bksave() { BKSAVE.download(); }
function upload_bksave() { BKSAVE.upload(); }

/*
 Cheating tool;
 Known addresses in various games.
*/

/* 
Helps finding lives in games
Press Ctrl+L, die, Ctrl+L, die, Ctrl+L
See console for possible address.
*/

cheatings = new function(){
 
 var self = this;

 this.cheathelp = function() {
	
  alert("Lives cheating tool available:\n"+
	"1.Start a game (see all lives), press Ctrl+L;\n"+
	"2.Die (lives now -1), press Ctrl+L again;\n"+
	"3.Die again (lives now -2) and press Ctrl+L third time.\n"+
	"Tool will look for lives counter and fix it to the initial.\n");
 }
	
 var lv_dmp = {c:0,a:[]};
 var lv_cht = [];
 	
 this.livesfinder = function() {
 
  var a=lv_dmp;
  a.a[a.c] = read16dump();
  var memChr = prep_arr_str(a.a[a.c]);
  //
  // to look the dump into Developers Tools of the browser
  console.log(memChr);
  //
  a.c++;
  if(a.c==3) {
	var f=0, s="\n";
	lv_cht = [];
	for(var i=0;i<a.a[0].length;i++)
		if(a.a[0][i]==a.a[1][i]+1 && a.a[1][i]==a.a[2][i]+1) {
		 lv_cht[f++]={adr:(i<<1),val:a.a[0][i]};
		 s+='addr='+(i<<1)+ " values=" +
			a.a[0][i]+','+a.a[1][i]+','+a.a[2][i]+'(now)\n';
		 console.log(s);
		}
	if(f) alert("Found "+f+" addresses, cheating now!" + s);
	else alert("Found nothing.");
	a.c=0;
	}
  else alert('saved RAM dump: ' + a.c + '. of 3' );

 }
 
 function prep_arr_str( arr ) {
	var b = [];
	for(var i=0;i<arr.length;i++) {
		b[i]="" + (i<<1) + ": " + arr[i];
	}
	return b.join('\n');
 }
 
 function livescheat() {
	for(var i in lv_cht)
		base.writeWord(lv_cht[i].adr, lv_cht[i].val);	// cheating'	
 }
 
 
 function disable_Esc() {
	if(!(GAME.flags&1024)) {
		GAME.flags|=1024;	// toggle on
		touch_subst_keys.push({ f:1000, bk:32 });	// Turn off ESC (Stop)
		keymap.disabledESC = true;
	}
 }
 
 
 this.hack = function() {
 
 var o=base.FakeTape, fn=o.filename, D=fdc.drives;
 var dskA=(D.length>0 ? D[0].imageName : "");
 var dskB=(D.length>1 ? D[1].imageName : "");
 var f2 = GAME.f2;
 var n=((fn && fn.length>0) ? fn : (f2 ? f2 : '' ));

 switch(n) {
 case "VALLEY.BIN":
	if(!valleyHooked) {
		setInterval('cheatings.valleyInit()',1000);	// VALLEY.BIN sprite flicker workaround, see cheatings.valleyInit
	}

	base.writeWord(3140,9<<8); // set lives always =9
	break;

 case "DIGGER.BIN":
	disable_Esc();
	base.writeWord(2226,8); // set lives always = 8
	break;
 
 case "NAVVY.BIN":
	base.writeWord(15872,65535); // set always = 3
	break;

 case "AFRICA.BIN":
	base.writeWord(5792,99); // set always = 99
 	break;

 case "PANGO.BIN":
	base.writeWord(8770,51); // set always = 3
	break;

 case "CIRCLER.BIN":
	base.writeWord(8066,8); // set always = 8
	break;

 case "BOLDER.BIN":
	base.writeWord(2120,100); // set always = 3
	break;

 case "LODERUN.BIN":
	base.writeWord(1006,10); // set always = 3
	break;

 case "KLADJ.BIN":
	base.writeWord(7966,7); // set always = 7
	break;

 case "TARZAN.BIN":
	base.writeWord(1006,5);// set always = 5
	break;

 case "JETMAN.BIN":
	base.writeWord(4240,9); // set always = 9
	break;

 case "F15.BIN":
	if(!f15Hooked) {
		setInterval('cheatings.f15Init()',1000);	// F15.BIN sprite flicker workaround, see f15OverlayOn
	}
	base.writeWord(844,8);// set always = 8
	var a = (GAME.flags&1);
	if(!(GAME.flags&1)) {
		GAME.flags|=1;	// toggle on
		touch_subst_keys.push({ f:46, bk:49 });		// DEL button as 1
	}
	break;

 case "POPCORN.BIN":
	base.writeWord(2944,8); // set always = 8
	base.writeWord(2956,8);
	break;
	
 case "TETRIS.BIN":
	var a = (GAME.flags&1);
	if(!(GAME.flags&1)) {
		GAME.flags|=1;	// toggle on
		touch_subst_keys.push({ f:46, bk:48 });		// DEL button as 0
	}
	break;
 case "COURIER.BIN":
	disable_Esc();
	break;
 }

if(GAME.name)
 switch(GAME.name) {	 
 // The new Prince Of Persia 
 case "POP":
	if((GAME.flags&2)==0) {
		GAME.flags|=2;
		setInterval('cheatings.hack()',2000);
	}
	if((GAME.flags&4)==0 && v2216==2551) {
		sHelper(1,8); 
		GAME.flags|=4;		 
	}
	var v2216 = base.readWORD(2216);
	if((GAME.flags&1)==0 && v2216==1) {
		// set Enter as X, Esc as F1 :)
		touch_subst_keys = [{ f:10, bk:120 }, {f:1000, bk: 112}];
		GAME.flags|=1;
		sHelper(1,1);
		var Q = GE("POPLVL");
		if(Q!=null) Q.innerHTML = _POP_prep_list();
	}
	break;
 // The Goonies 
 case "Goonies":
	var v12580 = base.readWORD(12580);
	if( v12580 < 50 ) base.writeWord(12580, 50);			// I dont wana die...
	break;	
 }
 
 if(GAME.f)
  switch(GAME.f) {
  case "#Revolt":
	if(base.readWORD(596)==2) base.writeWord(596,3); // set always = 3
	break;
	
  case "#prince1":
	if(base.readWORD(11572)<10) {
		base.writeWord(11572,6);	// health
		base.writeWord(14020,512);	// time left 59min
		}
	break;
 }

 livescheat();	// in BK_MAIN.js lives cheating tool

 }

 /*
  VALLEY.BIN (King's Valley port) sprite flicker workaround.

  ToDo: The flicker is NOT solved in VALLEY.BIN itself today. The game erases
  each sprite (restores the saved background, routines 0o3614/0o11016) and redraws it
  slowly on the live screen (0o3576 save, 0o4020 draw, loop 0o5560), with the sparkle
  tile pass 0o5240 in between. A sprite is missing for about 15..30 ms of every update, so
  the man and the mummies blink and lose parts on every emulator and on real hardware.
  The proper fix is a binary patch (build the new sprite picture in a RAM buffer and
  copy it to the screen in one short step). This JS code is only a workaround for this emulator.

  How it works: the emulator shows the screen once per FPSloop burst (base.updCanvas).
  Just before that, we draw every active sprite again (same formulas as 0o4020) from the
  game's own object fields, let updCanvas() show it, and then put the original screen
  bytes back. The game never sees our pixels, so its save-under buffers cannot get
  ghosts. Drawing again over an already drawn sprite changes nothing (the draw is idempotent).

  Object fields (R3 = 0,2,4,6):  600(R3) map position (0 = object unused),
  60(R3) screen address of the sprite (0 = invisible), 51(R3) width in bytes,
  70(R3) sprite data pointer (column after column, 18 rows each), 631(R3) mask colour
  (objects 2..6 only; the man, R3=0, is drawn without a mask).
  Not redrawn: the small second layer that 0o4224..0o4412 draws for some enemies.
 */
 var valleyHooked = 0, valleyUndo = [];

 function vRB(a) { return (base.readWORD(a & 0xFFFE) >>> ((a & 1) ? 8 : 0)) & 255; }
 function vWB(a, b) {
	var w = a & 0xFFFE, v = base.readWORD(w);
	if(a & 1) v = (v & 0x00FF) | (b << 8); else v = (v & 0xFF00) | b;
	base.writeWord(w, v);
 }

 function valleyOverlayOn() {
	valleyUndo = [];
	for(var o = 0; o < 8; o += 2) {
		if(base.readWORD(0o600 + o) === 0) continue;		// object unused
		var A = base.readWORD(0o60 + o), D = base.readWORD(0o70 + o);
		var W = vRB(0o51 + o);
		if(A < 0o40000 || A > 0o77777 || W < 1 || W > 4 || D < 0o400) continue;
		var M = o ? vRB(0o631 + o) : 0;						// mask colour, man has none
		for(var c = 0; c < W; c++) {
			for(var r = 0; r < 18; r++, D++) {
				var d = vRB(D), addr = A + c + r * 64;
				if(addr > 0o77777) continue;
				var s = vRB(addr);
				var asr = (d >> 1) | (d & 0x80);				// ROR of a sign extended byte
				var n = M ? ((s & ~asr) | (d & ~M)) & 255 : ((s & ~asr) | d) & 255;
				if(n !== s) {
					valleyUndo.push(addr, s);
					vWB(addr, n);
				}
			}
		}
	}
 }

 function valleyOverlayOff() {
	for(var i = valleyUndo.length - 2; i >= 0; i -= 2)		// backwards: first original value wins
		vWB(valleyUndo[i], valleyUndo[i + 1]);
	valleyUndo = [];
 }

 // called by timer; hooks the screen update once VALLEY.BIN is the loaded game
 this.valleyInit = function() {
	if(valleyHooked) return;
	var fn = base.FakeTape ? base.FakeTape.filename : "";
	if(fn !== "VALLEY.BIN" && GAME.f2 !== "VALLEY.BIN") return;
	valleyHooked = 1;
	var origUpd = base.updCanvas;
	base.updCanvas = function() {
		var fn2 = base.FakeTape ? base.FakeTape.filename : "";
		if(fn2 !== "VALLEY.BIN" && GAME.f2 !== "VALLEY.BIN") return origUpd.call(base);
		valleyOverlayOn();
		origUpd.call(base);
		valleyOverlayOff();
	}
 }


 /*
  F15.BIN sprite flicker workaround.

  ToDo: The flicker is NOT solved in F15.BIN itself today. The game restores the saved
  background of a sprite (0o11040 for the plane, 0o13362 for the enemy slots) and redraws it a
  little later on the live screen, so the plane and the enemies are missing for a large
  part of the time on every emulator and on real hardware. The proper fix is a binary patch
  (compose the new picture in a RAM buffer and copy it to the screen in one short step).

  Here the emulator shows the screen once per run loop burst (base.updCanvas). Just before
  that the sprites are drawn again from the game's own variables, and right after it the original
  screen bytes are put back, so the game never sees these pixels.

  Sprite = 16 rows x 4 bytes, row stride 64 bytes. A screen address >= 0o100000 wraps to
  address - 0o40000 on every row (the game scrolls the screen with 0o177664). The picture is a
  64 byte mask (cleared with BIC) followed by a 64 byte sprite (set with BIS), as the game does
  in its temporary buffer, so drawing it twice changes nothing.
   - plane: screen address in 0o37700, mask 0o11210, sprite 0o11110. Not drawn when the address is
     in the 8 word list at 0o37400 (the game then draws only the background).
   - enemies and shots: 4 slots, screen address in 0o37100+2*i (0 = free slot), pointer to the
     mask+sprite block in 0o37110+2*i.
  Not redrawn: the ground target explosions (list at 0o37440...).
 */
 var f15Hooked = 0, f15Undo = [];

 function f15RB(a) { return (base.readWORD(a & 0xFFFE) >>> ((a & 1) ? 8 : 0)) & 255; }
 function f15WB(a, b) {
	var w = a & 0xFFFE, v = base.readWORD(w);
	if(a & 1) v = (v & 0x00FF) | (b << 8); else v = (v & 0xFF00) | b;
	base.writeWord(w, v);
 }

 function f15Blit(A, mask, spr) {
	for(var r = 0; r < 16; r++) {
		var ra = A + r * 64;
		if(ra >= 0o100000) ra -= 0o40000;
		if(ra < 0o40000 || ra > 0o77774) continue;
		for(var c = 0; c < 4; c++) {
			var addr = ra + c, s = f15RB(addr);
			var n = ((s & ~f15RB(mask + r * 4 + c)) | f15RB(spr + r * 4 + c)) & 255;
			if(n !== s) {
				f15Undo.push(addr, s);
				f15WB(addr, n);
			}
		}
	}
 }

 function f15OverlayOn() {
	f15Undo = [];
	var pa = base.readWORD(0o37700);
	if(pa >= 0o40000 && pa < 0o140000) {					// 0o177777 etc. = game not running
		var pw = (pa >= 0o100000) ? pa - 0o40000 : pa, hit = 0;
		for(var i = 0; i < 8; i++) if(base.readWORD(0o37400 + i * 2) === pw) hit = 1;
		if(!hit) f15Blit(pa, 0o11210, 0o11110);
	}
	for(var j = 0; j < 4; j++) {
		var A = base.readWORD(0o37100 + j * 2), P = base.readWORD(0o37110 + j * 2);
		if(A < 0o40000 || A >= 0o140000 || P < 0o1000 || P > 0o37600) continue;
		f15Blit(A, P, P + 64);
	}
 }

 function f15OverlayOff() {
	for(var i = f15Undo.length - 2; i >= 0; i -= 2)			// backwards: first original value wins
		f15WB(f15Undo[i], f15Undo[i + 1]);
	f15Undo = [];
 }

 function f15Is() {
	var fn = base.FakeTape ? base.FakeTape.filename : "";
	return (fn === "F15.BIN" || (!fn && GAME.f2 === "F15.BIN"));
 }

 // called by timer; hooks the screen update once F15.BIN is the loaded game
 this.f15Init = function() {
	if(f15Hooked) return;
	if(!f15Is()) return;
	f15Hooked = 1;
	var origUpd = base.updCanvas;
	base.updCanvas = function() {
		if(!f15Is()) return origUpd.call(base);
		f15OverlayOn();
		origUpd.call(base);
		f15OverlayOff();
	}
 }

 return self;
}



 // ...cheat like this
setInterval('cheatings.hack()',8000);


// Prince of persia level adjustments
function _POP_prep_list() {
 var s = '<select id="POPLVLsel" title="Select starting level" onchange="_POP_selected()">';
 for(var l=1;l<=14;l++) s+='<option value="'+l+'">Level '+l+'</option>';
 s+='</select>';
 return s;
}

// Prince of persia level adjustments
function _POP_selected() {
 var q = GE("POPLVLsel"), v = q.value;
 base.writeWord(2216,parseInt(v));
 var Q = GE("POPLVL");		// remove selector
 Q.innerHTML = '';
}

// Make also X and Enter work as leftAlt
function _POP_altkey() {
	
	var c = (GAME.flags&16);
	if(c) return;		// wait a second
	
	var a = (GAME.flags&8);
	if(!a) GAME.flags|=8;	// toggle on
	else GAME.flags-=8;		// off
	a = (GAME.flags&8);
			
	// use this small div
	var W = GE("Work0");
	W.innerHTML = '<img src="' + img_folder() + (a ? "red-on-16.png" : "red-off-16.png") + '" width="16" height="16">';
	var S = W.style;
	S.left = '10px';
	S.top = '40px';
	S.width = '20px';
	S.height = '20px';
	S.visibility = "visible";
	S.zIndex = 9990;
		
	// Start substitute for:
	// Left 8  ->   Alt+Left 136
	// Right 25  ->  Alt+Right 153
	// Up 26 -> Alt+Up 154
	// Down 27 -> Alt+Down 155
	//
	var t=touch_subst_keys;
	if(a) {
		t.push({ f:8, bk:136 });
		t.push({ f:25, bk:153 });
		t.push({ f:24, bk:154 });
		t.push({ f:27, bk:155 });				
		}
	else
		{
		for(var i=0;i<4;i++) t.pop();
		}
}

//
// To hook touch presses on canvas
// For touch buttons should use touch_subst_keys array (in touches.js)
// 
function cheats_onPress(key) {
	
 if(GAME.name)
  switch(GAME.name) {
  case "POP":
	if(GAME.flags&1) {
		if(key=='key_f1' || key=='key_enter') {
			var c = (GAME.flags&16);
			if(!c) {
				_POP_altkey();
				GAME.flags|=16;	// toggle on to ignore other...
				setTimeout('GAME.flags-=16',999);
			}
		}
	}
	break;
 }
}


function cheats_onRelease(key) {
	
}

// This can substitute keyboard(!) keys
function cheats_pushKey(key_code) {
 
 if(GAME.name)
  switch(GAME.name) {
  case "POP":
	if(GAME.flags&1) {
		if(key_code==120) _POP_altkey(); // if x pressed, simulate Alt press
		if(GAME.flags&8) {
			switch(key_code) {
			case 8:	key_code=136; break;
			case 25: key_code=153; break;
			case 24: key_code=154; break;
			case 27: key_code=155; break;
			}
		}
	}
	break;
  }
 //console.log("keycode:"+key_code);
	
return key_code;
}


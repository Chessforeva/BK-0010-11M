
/* BK: AY clock = 12MHz/7 = 1.714286 MHz (BKEmu). xCps = 64 * (nextCycle() calls per sample + 1),
   calls per sample = 2 * clock / sampleRate. SoundRenderer sets the real output rate. */
var BK_AY = { clock:1714286, xCps:0 };
BK_AY.setRate = function(rate) { BK_AY.xCps = Math.round(64*(2*BK_AY.clock/rate + 1)); };
BK_AY.setRate(48010);

AY8910 = function()
{
  var self = this;

  var /*int*/xCps=0,c32=0;
  var /*int*/xSubPos=0;
  var /*int*/cy16=0;

  var /*int[16]*/ayRegs = [];
  var /*int*/R=-1;	/* selected reg */
	
  var /*int[]*/vol = [ 0, 1, 2, 3, 5, 7, 11, 15, 22, 31, 45, 63, 90, 127, 180, 255 ];
	
  var /*int[3]*/tones = [0,0,0];
  var /*int[3]*/toneCntrs = [0,0,0];
  var /*int[3]*/toneToggles = [0,0,0];
  var /*int*/ePeriod=0;
  var /*int*/eCntr=0;
  var /*int*/e=0;			/*envelope*/
  var /*int*/ne=0;		/*negative env.*/
  var /*boolean*/st = false;
  var /*int*/nSR=65535;	/* noise */
  var /*int*/nPeriod=0;
  var /*int*/nCntr=0;

  var mix=0;	// mixed 3 channels
  
  self.mixed = true;	// mix (faster) or not (slower)
  
  var U = [0,0,0];	// values, if unmixed
  
  self.On = false;
  
  function init()
  {
   xCps = BK_AY.xCps;
   c32 = xCps * 32; // may be splitted from xCaps
   for(var i=0;i<16;i++) ayRegs[i]=0;
  }

  // upd-21.12.26  state hooks used by bksave.js
  this.saveState = function()
  {
    return { regs:ayRegs.slice(0,16), R:R, tones:tones.slice(0,3), toneCntrs:toneCntrs.slice(0,3),
             toneToggles:toneToggles.slice(0,3), ePeriod:ePeriod, eCntr:eCntr, e:e, ne:ne, st:st,
             nSR:nSR, nPeriod:nPeriod, nCntr:nCntr, mix:mix, U:U.slice(0,3),
             xSubPos:xSubPos, cy16:cy16 };
  }
  this.loadState = function(/*object*/ s)
  {
    var i;
    for(i=0;i<16;i++) ayRegs[i] = s.regs[i];
    for(i=0;i<3;i++) { tones[i]=s.tones[i]; toneCntrs[i]=s.toneCntrs[i];
                       toneToggles[i]=s.toneToggles[i]; U[i]=s.U[i]; }
    R = s.R; ePeriod = s.ePeriod; eCntr = s.eCntr; e = s.e; ne = s.ne; st = s.st;
    nSR = s.nSR; nPeriod = s.nPeriod; nCntr = s.nCntr; mix = s.mix;
    xSubPos = s.xSubPos; cy16 = s.cy16;
  }

  function /*void*/updateNoise() {
    if (nSR & 1) {
      nSR ^= 0x12000;
    }
    nSR >>>= 1;
  }

  function /*void*/nextCycle()
  {
	  
  if ((++cy16)>=16) {
    cy16=0;
	
    for (var i=0; i<3; ++i)
    {
      var /*int*/a = toneCntrs[i]-1;
      if (a <= 0) {
        a = tones[i];
        toneToggles[i]^=1;
      }
      toneCntrs[i]=a;
    }

    if ((--nCntr) <= 0) {
      nCntr = nPeriod;
      updateNoise();
    }

    if ((--eCntr)<= 0) {
        eCntr = ePeriod || 1;
        if (!st) {
          e = (++e) & 0xF;
          if (e == 0) {
            var /*int*/shape = ayRegs[13];

            if ((shape & 8) == 0) {
              st = true;
              ne=0;
            } else {
              if (shape & 2) ne=(ne^15)>>>0;
              if (shape & 1) {
                st = true; ne=(ne^15)>>>0;
              }
            }
          }
        }
      }
	  

    if(self.mixed) mix = 0;
     else { U[0]=0; U[1]=0; U[2]=0; }

    for (var c=0; c<3; ++c) {	/*mixing channels */
      
      var isOn = 1;
      if ((ayRegs[7] & (1<<c)) == 0) {
        isOn = toneToggles[c];
      }

      if (((ayRegs[7] & (8<<c)) == 0) && 
        ((nSR & 1) == 0)) {
        isOn = 0;
      }

      if(isOn) {
		
          var amp = ayRegs[(8+c)];

          if ((amp & 0x10) != 0) amp = e^ne;
	  
	  var v = vol[(amp&15)>>>0];
      
          if(self.mixed) mix+=v;
	   else U[c]+=v;
	}
    }
	
   }
  }
  
  function nextMixed()
  {
      xCps = BK_AY.xCps; c32 = xCps * 32;
      var /*int*/step = 64 - xSubPos;
      var /*int*/Rem = xCps-step;
      
      var a=(mix * step);	// accum.

      while (Rem >= 64) {
        a+=(mix<<6);	//*64
        Rem -= 64;
        nextCycle();
      }

      xSubPos = Rem;

      return F(a+(mix*Rem));
  }
  
  function F(v) {
	v/=c32;
	if(v>64)v-=128;
	return v;
  }
      
 /*int*/this.nextSample = function()
  {
      if(self.mixed) return nextMixed();
      xCps = BK_AY.xCps; c32 = xCps * 32;
      
      var /*int*/step = 64 - xSubPos;
      var /*int*/Rem = xCps-step;

      var a=(U[0] * step), b=(U[1] * step), c=(U[2] * step);	// accum.

      while (Rem >= 64) {
        a+=(U[0]<<6);	b+=(U[1]<<6); c+=(U[2]<<6); //*64
        Rem -= 64;
        nextCycle();
      }

      xSubPos = Rem;
      return [ F(a+(U[0]*Rem)), F(b+(U[1]*Rem)), F(c+(U[2]*Rem)) ];
  }

  /*void*/this.setRegIndex = function(/*int*/reg) {
    R = reg;
  }

  /*void*/this.writeReg = function(/*byte*/data)
  {
    if ((R >= 0) && (R < 16)) {
		ayRegs[R] = data;
      if ((R >= 0) && (R <= 5))
      {
        for (var i=0; i<3; ++i)
		{ var j=i<<1; tones[i] = ((ayRegs[j] | (ayRegs[j+1] << 8)) & 0xFFF); }
      } else if ((R == 12) || (R == 11)) {
        ePeriod = (ayRegs[11] | (ayRegs[12] << 8)) << 1;	// 16 steps here, the real envelope lasts 256*EP/clock
      } else if (R == 6) {
        data &= 0x1F;
        nPeriod = (data*2);
	}
	else if (R == 13)
	{
        //e = 0;
        //ne =((data & 4) ? 0 : 15);

	// The correct initial amplitude direction should match the shape's attack bit
	// shape bit2 = attack: 0 means start high (decay), 1 means start low (attack)
	// So ne=0 when attack=1 (starting low, going up) is actually correct...
	// BUT e starts at 0 always - meaning attack shapes start silent, decay shapes start silent too
	// Fix: for decay (attack=0), start e at 15:
        e  = ((data & 4) ? 0 : 15);
        ne = 0;

        st = false;
        eCntr = ePeriod;
	}
    }
  }
  

  	// To force init from outside (can distort)
	// Can't use it in the middle of playing...
	
	this.initAY = function () {
	
    // Disable all channels (reg 7 = 0x3F = all tone+noise disabled)
    self.setRegIndex(7);
    self.writeReg(0x3F);

    // Zero all volumes
    self.setRegIndex(8);  self.writeReg(0);
    self.setRegIndex(9);  self.writeReg(0);
    self.setRegIndex(10); self.writeReg(0);

    // Zero all tone periods
    self.setRegIndex(0);  self.writeReg(0);
    self.setRegIndex(1);  self.writeReg(0);
    self.setRegIndex(2);  self.writeReg(0);
    self.setRegIndex(3);  self.writeReg(0);
    self.setRegIndex(4);  self.writeReg(0);
    self.setRegIndex(5);  self.writeReg(0);
	
	}

  init();

  return self;
}

/*
  AYBank: several independent AY8910 chips (BK: TurboSound = 2 chips, the player of timeCS uses it).
  Every chip has its own tone/noise/envelope/mixer registers, outputs are summed.
  Chips never written to are skipped (cheap). With one chip written (all old software) the
  result is identical to a plain AY8910.

  Chip selection, as TurboSound does it: a register number 255 (BK: word 0 written to 177714
  because the emulator inverts the byte) selects chip 0, 254 selects chip 1, 253 chip 2.
  Such "register" is never passed to the chip. To be safe for the old software, chips 1 and 2
  can be selected only after the register number 255 has been seen once (a TurboSound aware
  program always starts with it). Set .turbo=false to switch this off.

  Explicit access: setChipReg(chip,reg), writeChipReg(chip,val).
  The old calls setRegIndex()/writeReg() go to the current chip.
*/
AYBank = function(nChips)
{
  var self = this;
  var chips = [], used = [], idx = [], nUsed = 0, mixed = true, cur = 0, armed = false;

  for(var i=0; i<nChips; i++) { chips.push(new AY8910()); used.push(false); idx.push(0); }

  self.On = false;
  self.turbo = true;
  self.chips = chips;

  Object.defineProperty(self, 'mixed', {
    get: function() { return mixed; },
    set: function(v) { mixed = v; for(var i=0;i<chips.length;i++) chips[i].mixed = v; }
  });

  self.activeChips = function() { return nUsed>0 ? nUsed : 1; }

  self.selectChip = function(n) { if(n>=0 && n<chips.length) cur = n; }

  self.setChipReg = function(chip, reg) {
    idx[chip] = reg;
    chips[chip].setRegIndex(reg);
  }

  self.writeChipReg = function(chip, val) {
    if(!used[chip]) { used[chip] = true; nUsed++; }
    chips[chip].setRegIndex(idx[chip]);
    chips[chip].writeReg(val & 255);
  }

  /* old single-chip API: goes to the current chip */
  self.setRegIndex = function(r) {
    if(self.turbo) {
      if(r===255) { armed = true; cur = 0; return; }
      if(armed && (r===254 || r===253)) { self.selectChip(255-r); return; }
    }
    self.setChipReg(cur, r);
  }
  self.writeReg = function(v) { self.writeChipReg(cur, v); }

  self.nextSample = function()
  {
    var i, s;
    if(mixed) {
      s = 0;
      for(i=0;i<chips.length;i++) if(used[i]) s += chips[i].nextSample();
      return s;
    }
    var r = [0,0,0];
    for(i=0;i<chips.length;i++) if(used[i]) {
      var a = chips[i].nextSample();
      r[0]+=a[0]; r[1]+=a[1]; r[2]+=a[2];
    }
    return r;
  }

  // upd-21.12.26  state hooks used by bksave.js
  // chip 0 is returned as before (the "SND " chunk), the rest is in .bank (the "AYB " chunk)
  self.saveState = function()
  {
    var s = chips[0].saveState(), b = { cur:cur, armed:armed, turbo:self.turbo, used:used.slice(), idx:idx.slice(), chips:[] };
    for(var i=1;i<chips.length;i++) b.chips.push(chips[i].saveState());
    s.bank = b;
    return s;
  }
  self.loadState = function(s)
  {
    var i, b = s.bank;
    chips[0].loadState(s);
    nUsed = 0; cur = 0; armed = false;
    for(i=0;i<chips.length;i++) { used[i] = false; idx[i] = 0; }
    for(i=1;i<chips.length;i++) { chips[i] = new AY8910(); chips[i].mixed = mixed; }
    if(b) {
      for(i=1;i<chips.length && i-1<b.chips.length;i++) chips[i].loadState(b.chips[i-1]);
      for(i=0;i<chips.length;i++) { used[i] = !!b.used[i]; idx[i] = b.idx[i]|0; }
      cur = b.cur; armed = !!b.armed; self.turbo = !!b.turbo;
    }
    else used[0] = true;		// an old file: only chip 0 existed
    for(i=0;i<chips.length;i++) if(used[i]) nUsed++;
  }

  return self;
}

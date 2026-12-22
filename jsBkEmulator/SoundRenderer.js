/*

 Sounds adjusted for Chrome 02.2026

*/

SoundRenderer = function()
{
  var self = this;
  
  this.allowClear = true;		// can set not to clear buffer frequently

  var /*int*/xCPS = 0;
  var synth = null;
  var P = null;
  
  var B = [];	// real buffer to play
  var Bpos = 0;
  var Bz = 0;	// flag-count lasting same sound
  var Bclr = 0;	// flag-count should clear buffers
  var adjspd = 0;	// counter for speed adjusting

  var /*int*/ofs = 0;
  var /*int*/xAcc = 0;
  var /*int*/val = -16;
  var /*int*/synthVal = 0;  
  var /*int*/covoxVal = 0;
  var /*int*/bitVal = -16;
  
  var Chan = 1;		// Channels
  
  var context = null;
  
  self.On = false;	// sound on or off
  
  self.dirty = false;
  self.covox = false;
  self.cycles = 0;
  self.initpause = 0;	// pause, if too slow
  
  var last = [0,0,0];	// lasting sound
  var Bzc = 0;			// 3 loops only
  this.sound_last = 1;	// 1 x sample ...
  
  this.setSynth = function(S) { synth = S; }

  // upd-21.12.26  state hooks used by bksave.js
  // Only the emulated signal state is saved. The audio buffer is host-side, it is dropped.
  this.saveState = function()
  {
    return { cycles:self.cycles, ofs:ofs, xAcc:xAcc, val:val, bitVal:bitVal,
             covoxVal:covoxVal, synthVal:synthVal, covox:self.covox, dirty:self.dirty };
  }
  this.loadState = function(/*object*/ s)
  {
    self.cycles = s.cycles; ofs = s.ofs; xAcc = s.xAcc; val = s.val; bitVal = s.bitVal;
    covoxVal = s.covoxVal; synthVal = s.synthVal; self.covox = s.covox; self.dirty = s.dirty;
    B = []; Bpos = 0; Bz = 0; Bclr = 0; adjspd = 0; last = [0,0,0]; Bzc = 0;
  }
  
  this.setSound = function(on) {

  self.On = on;
  if(on && context == null) {
	var A = (window.AudioContext || window.webkitAudioContext ||
		window.WebkitAudioContext);
		
	if(A==null) { soundOn=0; return; }	// wtf
	context = new A();
	BK_AY.setRate(context.sampleRate + 10);
	if(typeof(context.createScriptProcessor)=="undefined") {
		context = null; soundOn=0; return;
	}
	
	P = context.createScriptProcessor(4096, 3, 3);
	if(P!=null) P.onaudioprocess = onAudio;
	adjustSpeed(true);	// now the output sample rate is known
	}

  if(context != null && P!=null) {
	if(on) P.connect(context.destination);
		else {
		P.disconnect();
		clear2();
		}
	}
  
  }
 
  // Claude suggested noise filter for Covox samples
  //  
  // Stage 1: One-pole IIR low-pass (runs before push to AudioContext)
  // alpha ~0.25 for 48kHz = ~600Hz smoothing, tune to taste
  var Fp = 128;	// previous
  function lowpass(x) {
    Fp += 0.25 * (x - Fp);
    return Fp;
  }

  // Stage 2: Delta clipper — hard cap on how fast signal can jump per sample
  var Fl = 128;	// last
  function deltaClip(x) {
    var d = x - Fp;
    if ( (d>=0 ? d : -d) > 25/*MAX_DELTA*/) {
      Fl += (d>=0 ? 1 : -1) * 25/*MAX_DELTA in -255..255 scale*/;
    } else Fl = x;
    return Fl;
  }

  // Use them in sequence on each value:
  function FilterNoise(raw) {
    return deltaClip(lowpass(raw))|0;
  }
  
  function clear2() {
	if(!self.initpause) { B = []; Bpos = 0; Bz = 0; }
	adjustSpeed();
	adjspd=0;
	ofs = 0;
	Bclr = 0;
	last = [0,0,0];
  }

  this.clear = function(a) {
	if(a) clear2();
	else {
		if(self.allowClear) Bclr++;	// now will wait for silence and then clear
		else {
			if(B.length&0x100000) {
				var r = Bpos-10240;
				if(r>0) {
					B.splice(0,r);
					Bpos-=r;
					}
			 }
			}
		}
  }
	//~every .0232s 
  function onAudio(e) {
  	
    var p = Bpos, O, O2, c12 = (Chan==1);
    for(var C=0; C<Chan; C++) {
	
	O = e.outputBuffer.getChannelData(C);
	
	// if one channel, then the second is copied
	if(c12) O2=e.outputBuffer.getChannelData(1);		// if speaker, then write on both the same
	
	var j=0, Sz = O.length, L = B.length;
	
	if(self.initpause)
	{
	 self.initpause--;
	 while(j<Sz) {
		if(c12) O2[j]=0;
		O[j++]=0;
		}
	}
	else
	{
	 p = Bpos;
	 
	 if(c12) {	/* 1 channel */
	   while(j<Sz && p<L) {
	    O2[j]=B[p];			// simply copy 2nd from 1st
		O[j++]=B[p++];
		}
	  }
	 else {	/* 3channels */
	   while(j<Sz && p<L) O[j++]=B[p++][C];
	  }
	  
	 if(j>0) {
		Bz=0;
		if(j<Sz && p>1 /*&& !synth.On*/) Bz=1;
		}

	  // smooth sound
	 last[C] = (p==0 ? 0 :(Chan==1 ? B[p-1] : B[p-1][C]));		// the lasting sound cases
	 if(c12) last[1]=last[C];			 
			 
	 if(Bz) {
				// little lasting sound, if emulator too slow
		while(j<Sz) {
			if(c12) O2[j]=last[1];
			O[j++]=last[C];
			}
		Bzc = (++Bzc)&3;
		if(!Bzc) last = [0,0,0];
		}
	 else Bzc=0;
		
	 if(C==(Chan-1)) {		// adjust counters and buffers
		
	 if(Bclr) {
		switch(Bclr) {
		case 1: if(j<Sz) clear2(); break;	// if nothing to play, clear
		case 2: if(last[C]==0) clear2(); break;	// if last sound is 0, also clear
		}
	  }
	 }
	
	 while(j<Sz) {			// fill 0s till end
		if(c12) O2[j]=0;
		O[j++]=0;
		}
	}
	
	}	// each channel
    Bpos = p;

  }
  
  function adjustSpeed(c)  {
	  
    var S = BK_speed, spd = (c ? (S.mhz ? S.mhz : S.cyc*S.fps) : S.avgCycles);
	
	/* cycles per sample */
    var rate = (context ? context.sampleRate : 48000) + 10; /*better be prepared on time*/
	
    xCPS = Math.round(spd * 4096 / rate);	// with the fraction
  }
  
  this.adjConstSpeed = function()  { adjustSpeed(true); };
  

 /*void*/this.updateTimer =  function()
  { 
    var /*long*/cy = cpu.Cycles;
    var /*int*/xStep = /*(int)*/(cy - self.cycles) * 4096;
    var /*int*/xRem = xCPS - ofs;

    if (xStep < xRem)
     {
	xAcc += val * xStep;
	ofs += xStep;
     }
    else
     {
	xAcc += val * xRem;
	cSum( xAcc );
	xStep -= xRem;
	ofs = 0;
	xAcc = 0;
	
	while (xStep >= xCPS) {
		cSum(val * xCPS);
		xStep -= xCPS;
	}
	
	xAcc = (val * xStep);
	ofs = xStep;
	
	if(!self.initpause && (++adjspd)>50000) self.clear();

     }

    self.cycles = cy;
    
    if(!self.covox) covoxVal = 0;
    if(!synth.On) synthVal = 0;
    if(!self.On) bitVal = -16;
  }

  // Browser clamps output to [-1,1] and a hard clamp is heard as crackle.
  // Linear up to 0.8, then smoothly bends towards 1.0
  function softLimit(x) {
    var a = (x<0 ? -x : x);
    if(a <= 0.8) return x;
    a = 0.8 + 0.2*Math.tanh((a-0.8)/0.2);
    return (x<0 ? -a : a);
  }

  function cSum(A) {

    var g,c;

    if(synth.On) {
		synthVal = synth.nextSample();	// 1 mixed or 3 channels
		if(synth.mixed) {
			c = synthVal-val;

			// this smoothing filter has been removed, distorts the sound sometimes
			//val+=(c>32?32: (c<-32?-32:c));	// smoothing
			val += c;

			g = softLimit( val / (10 * synth.activeChips()) );	// 10 per chip, so more chips will not overflow
	
			}
		else {
	
			var nn = 2 * synth.activeChips();		// independent 3 channels, may be slow. Was x1 (hard clipped over 1.0); 2 keeps it loud, soft limiter does the rest
			g = [ softLimit(synthVal[0]/nn), softLimit(synthVal[1]/nn), softLimit(synthVal[2]/nn) ];
			synthVal=0; val=0;
			}
		}
    else if(self.covox)		// 1 channel
		{	//...2)phase
		c = covoxVal-val;
		
		// this smoothing filter has been removed, distorts the sound sometimes
		//val+=(c>32?32: (c<-32?-32:c));
		val += c;

		g = val;
		
		if(!self.dirty) {
			
			//Gemini says:
			//In the world of 8-bit digital audio, 128 is the magic number
			// because it is the exact midpoint of a byte (0 to 255).
			//By subtracting 128, you align your signal perfectly with the Zero-Crossing line.
			//The speaker cone now rests at its natural physical center.
			//You are eliminating "Audio DC Offset".
			
			g -= 128;				// Gemini says, it is 
			g /= 128;				// This sounds much better
			}
		}
	else g = (A/xCPS)/256;	// 1 channel

    var q = Chan;
    Chan = (synth.On && !synth.mixed ? 3 : 1);
    if(Chan!=q) clear2();
    
 /* The correct float values should be [-1.0 ... 1.0],
     but this [-255 ... 255] sounds much better. */
 	
    for( var i=0; i<self.sound_last; i++) B.push(g);
  }
  
  /*void*/this.updateBit = function(/*int*/maskedVal) {
    self.updateTimer();
    bitVal = ((maskedVal==0) ? -16/*Off*/ : 16/*On*/);
    val = (bitVal + covoxVal + synthVal);
  }

  /*void*/this.updateCovox = function(/*int*/value) {
    self.updateTimer();
    var v = (value&255)>>>0;
	
	if( self.dirty ) {
		covoxVal = ( v&128 ? v-256: v);
	}
	else {
		// The current int values are optimal.
		covoxVal = v;	//  don't see any improvements on FilterNoise(v);
	}
	
  }

  adjustSpeed();
  
  return self;

}


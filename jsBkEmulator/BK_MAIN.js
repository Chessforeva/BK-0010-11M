/*

BK emulator,  2018.mar 
 
эмулятор БК-0010-01, БК-0011M

*знания от webmsx.org (круто)
исходн. рекомп. java BK2010 -
 наиболее приятный прогр.текст для портации, минимальный и понятный,
 и 32-бит переменные.

GUI кривой, сил нету, все можно доулучшать :)
 
*/

QBusReadDTO = function(v)
{
  /*short*/this.value = v;
  
  return this;
}


function BKautokeys(pop)
{
 var v = BK_autokeys;
 if(pop) v.shift();
 else if(v.length && v[0]) { pushKey(v[0]); v[0]=0; }
}
function BK_starttape(starter) {
switch(starter) {
case 1://BIN binary file
	/* mo\nm\nm\ns\ns\n */
 BK_autokeys = [ 109,111,10,109,10,109,10,115,10,115,10]; break;
case 2://COD basic text for interpreter
	/* cload"m",r\n" */
 BK_autokeys = [ 99,108,111,97,100,34,109,34,44,114,10]; break;
case 3://COD basic text for interpreter
	/* csave"m"\n" */
 BK_autokeys = [ 99,115,97,118,101,34,109,34,10]; break;
 } 
}

//--------------------
//  on loaded
//--------------------
function FPSinit()
{
 if(base.DRAW()) {
	FPSloop();
	BK_speed.initTicker();
	}
 else setTimeout('FPSinit()',999);
}

// There hould not be other requests while running fast (loading disks)
var Oz = { on:0, tk:0, fps:6000, loops:500000, fdd_c:0 };

//
function runfast() {
	Oz.tk = 60;
	Oz.on = 1;
}
	
//--------------------
// The Main Loop
//--------------------
function FPSloop( onetime )
{
 if(TOUCH_CTRL.infoactivated) {
	  
	  if( (--TOUCH_CTRL.infoactivated)==0 ) base.DRAW();
  }
 else {

 if(!dbg.active) {

  if( onetime || !BK_speed.anim) {
  
  if( !(base.dsks && fdc.drives.length==0) )	// are we waiting for disk drop?
  {
	// if not then process

  if(Oz.on && soundOn) Oz.on=0;
  
  var to=cpu.Cycles + BK_speed.cyc + (Oz.on ? Oz.loops : 0);	// bunch of cycles
  Oz.fdd_c = 0;
  
  var d=0, tp = base.FakeTape.prep;
  /* takes most CPU */
  while(cpu.Cycles<to)
	{
	cpu.exec_insn();
	if(dbg.bp && (dbg.step || dbg.breakpoints()) ) {
		dbg.bp = 0;		// returning from breakpoint
		dbg.step = 0;
		dbg.show();
		break;
		}
	if(tp && base.FakeTape.prep) base.TapeEMT36();
	}
	
  base.sound_push(); // sounds

  BK_speed.count();
  
  /*once per loop*/
  base.minimizeCycles();	// avoid extreme numbers
  
  var key = keymap.pollKey();
  if(key==32 && BK_autokeys.length) BK_autokeys = [];  
  
  if (key > -1) base.keyboard_punch(key);
  else base.keyboard_setKeyDown(keymap.pollKeyHold());
  key = keymap.pollEvents();
	
  if (key&1) cpu.nmi();
  if (key&2) base.cycleVideomodes();
  if (key&4) cpu.reset();
  base.joystick_setState(joyMapper.getJoystickState());

  if(key<=0) BKautokeys(0);
  
  base.irq();	// may be little to rare
  
  base.updCanvas();	// little faster ;)
  //base.DRAW();
  
  }
  }
  
 }
 }
 
 if(!onetime) setTimeout('FPSloop()',(1000/(BK_speed.fps+(Oz.on ? Oz.fps : 0)))|0);	// next loop after
 
 if(Oz.tk) {
   if(!Oz.on) Oz.tk = 0;
   else if((--Oz.tk)== 0) Oz.on = 0; // turn off fast mode
  }
 else if(!soundOn && Oz.fdd_c>1200) {
   runfast();		// make faster disk operations
 }
}

function ck_extension( file, ext ) {
	return (file.toLowerCase().lastIndexOf(ext.toLowerCase()) == (file.length-ext.length));	// upd-21.12.26 was (file.length-4), now any extension
}

_GBIN = {
	i:null,
	size:0
};

/* Files to process */
Gbin.onGotAll=function(A)
	{
		GE("BKshow").innerHTML = '';	// clear the progress bar
	
		// Find the largest file in the extracted zip
		var B = _GBIN;
		B.i = null; B.size = 0;
		
		var L = A.length;
		if(L<=1) return;	// Will process it on onGot()
	
		var extensions = [".hdi",".bkd",".img",".rom",".bin",".cod",".bksave"];		// upd-21.12.26 .bksave
				
		var fn,bytes,l;
		for(var i=0;i<L;i++) {
			fn = A[i].name;
			bytes = A[i].data;
			l = bytes.length;
			if(i==0&&L==1&&ck_extension(fn,".zip")) {
				return;	// same zip, do nothing
			}
			if(B.i===null || B.size<l) {
				for(var j=0;j<extensions.length;j++) {
					if(ck_extension(fn,extensions[j])) {
						if(B.size<l) { B.i = i; B.size=l; }
					}
				}
			}
		}
		if(B.i!==null) {
			fn = A[B.i].name;
			bytes = A[B.i].data;
			_gotFile(fn, bytes);
		}
	}

/* File to process */
Gbin.onGot=function(filename, bytes) {
	if(_GBIN.i===null) _gotFile(filename, bytes);
	}

function _gotFile(filename, bytes) {
	GAME.f2=filename;	// just save
	var f = filename.toUpperCase();
	if(f.length>7 && f.substr(f.length-7)==".BKSAVE") {		// upd-21.12.26 the saved state
		LoadFromImage(bytes, filename);					// see bksave.js
		return;
		}
	if(f.indexOf(".ROM")>0) {
		//cpu.reset();
		base.loadROM(filename, bytes);
		}
	if(f.indexOf(".BIN")>0) {
		cpu.reset();
		var o = base.FakeTape;
		o.prep=true; o.filename=filename; o.bytes=bytes;
			/*simply load into memory without monitor*/
		//if(!base.isM()) base.LoadBinFast();
			/*monitor is more accurate*/
		setTimeout('BK_starttape(1)',5000);
		}
	if(f.indexOf(".COD")>0) {
		var o = base.FakeTape;
		o.prep=true; o.filename=filename; o.bytes=bytes;
		setTimeout('BK_starttape(2)',5000);
		}
	if(f.indexOf(".IMG")>0 || f.indexOf(".BKD")>0) {
		var isA = (fdc.drives.length==0);
		if(!base.dsks) {
			if(!SMK && (boot_parms.ck && boot_parms.bk==0)) {
				base.setFDD10Model();
				boot_parms.ck = 0;
			}
			else base.setFDD11Model();
			}
		fdc.addDisk(filename,bytes);
		if(isA) cpu.reset();
		if(LOADDSK.length>1) {
			LOADDSK = LOADDSK.slice(1);
			GoDisks();	// read next disk
			}
		}
	if(f.indexOf(".HDI")>0) {
		if(!SMK) base.setSMK11Model();
		base.setHDDDisk(filename,bytes);
		var needA = (fdc.drives.length==0);
		if(needA) {
			LOADDSK = ["EMPTY.zip"];
			GoDisks();		// read empty disk to start it working
			cpu.reset();
			}
		}
	}

/* keypress processing */

function keyact(e){

var kwas=0;		// to prevent default browser action

if(e.type=="keydown") {
 if(e.keyCode==121 && dbg.active) { dbg.Run(); kwas=1; }
 if(e.keyCode==118 && dbg.active) { dbg.Step(); kwas=1; }
 if(e.keyCode==119 && dbg.active) { dbg.StepOver(); kwas=1; }
 if(e.keyCode==122 && !dbg.active) { dbg.show(); kwas=1; }
}

if(!kwas) {


if(overJoystick)	// when arrows,enter,space, touch buttons are pressed
	{
	e.keycode = e.which = joyMapper.keysubstit(e.keyCode || e.which);
	}
		
if(e.type=="keydown") keymap.keyHit(e);
if(e.type=="keyup") keymap.keyRelease(e);

if(e.type=="keydown") {
 if(e.keyCode==76 && e.ctrlKey) cheatings.livesfinder();
 if(e.keyCode==13 && (e.altKey || e.ctrlKey) && FullScreen==0) FullScreen=0.5;
}

}

if(!dbg.active || kwas==1) {			// needed for small input in debug

e.preventDefault();
e.stopPropagation();
}

}

// does fake key press action
// f=1 touch case, do not release
//

function pushKey(n,f) {

 if(n==1000) cpu.nmi();
 else
	{
	if(overJoystick && (n!=10))
		{
		EVENT.type="keydown";
		EVENT.keycode = EVENT.which = joyMapper.bk2asc(n);
		EVENT.location = 3;
		keyact(EVENT);	// make as NumPads key press 
		}
	else
		{
		keymap.key_byCodeHit(n);
		}
	if(!f) setTimeout('popKey('+n+')',450);
	}
}
function popKey(n) {
	if(overJoystick && (n!=10))
		{
		EVENT.type="keyup";
		EVENT.keycode = EVENT.which = joyMapper.bk2asc(n);
		EVENT.location = 3;
		keyact(EVENT);		// will be called on touchup or keyLifter
		}
	else
		{
		setTimeout('BKautokeys(1)',200);
		keymap.key_byCodeRelease(n);
		}
}

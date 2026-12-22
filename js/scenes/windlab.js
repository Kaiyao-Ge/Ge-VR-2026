import { experiment } from './handtest/experiment.js';
import { createLab } from './windlab/lab.js';
import { createView } from './windlab/view.js';
import { audioContext } from '../util/positional-audio.js';

export const {init,deinit}=experiment('wind',createLab,createView,v=>({
   phase:'wind',ready:v.ready,kept:v.kept,grab:v.grab,boat:{...v.boat},mill:{...v.mill},contacts:v.contacts,
   mode:v.mode,eye:v.eye,control:v.control?.id,edit:v.edit?.index,
   scout:{...v.scout},frozen:Object.keys(v.frozen),
   selected:v.loops.length?v.selected:null,rates:v.loops.map(l=>l.rate),
   gusts:v.wind.puffs.length,airPeak:v.wind.peak,
   seeds:v.cloud.seeds.length,seedHits:v.seedHits,skyHands:v.mini?v.ghosts.filter(g=>g.skyPose).length:0,
   splash:v.splash.power,audioState:audioContext.state,audioHz:audioContext.sampleRate,
   audioRms:v.audioRms??0,xrVisibility:window.xrFrame?.session.visibilityState,pageHidden:document.hidden,
   current:v.drift,stroke:v.stroke,wet:v.wet,aboard:v.loops.map(l=>l.aboard),
   waterContacts:v.shallows.contacts,localWaveMM:1000*v.shallows.peak,
   placement:v.edit&&v.loops[v.edit.index].placement,sailWind:v.sailWind,millWind:v.millWind
}));

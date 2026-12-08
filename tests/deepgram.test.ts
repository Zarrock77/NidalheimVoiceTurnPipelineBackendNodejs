import { jest } from "@jest/globals";
import { EventEmitter } from "node:events";

class Live extends EventEmitter {
  readyState=0;
  sendMedia=jest.fn();sendFinalize=jest.fn();sendKeepAlive=jest.fn();sendCloseStream=jest.fn();
  close=jest.fn(()=>{this.readyState=3;});
  on(event:string,cb:(...args:unknown[])=>void){this.removeAllListeners(event);return super.on(event,cb);}
  connect(){queueMicrotask(()=>{this.readyState=1;this.emit('open');});return this;}
  waitForOpen(){return this.readyState===1?Promise.resolve():new Promise<void>(r=>super.once('open',()=>r()));}
}
const lives:Live[]=[];
let liveOptions:Record<string,unknown>={};
const events={Transcript:'Results',UtteranceEnd:'UtteranceEnd'};
const emit=(live:Live,type:string,payload:Record<string,unknown>={})=>live.emit('message',{type,...payload});
jest.unstable_mockModule('@deepgram/sdk',()=>({
  DeepgramClient:class{listen={v1:{connect:async(options:Record<string,unknown>)=>{
    liveOptions=options;const live=new Live();lives.push(live);return live;
  }}};},
}));
const {DeepgramStreamingSTT}=await import('../src/deepgram.js');
const packet=(text:string,start=0,duration=1,flags={speech_final:false,from_finalize:false})=>({
  channel:{alternatives:[{transcript:text}]},is_final:true,start,duration,...flags,
});
beforeEach(()=>{lives.length=0;});

test('empty final results retain speech/finalization metadata',async()=>{
  const stt=new DeepgramStreamingSTT('fake');const final=jest.fn();stt.onFinal=final;await stt.start();
  emit(lives[0],events.Transcript,packet('',0,1,{speech_final:true,from_finalize:true}));
  expect(final).toHaveBeenCalledWith('',true,{fromFinalize:true,end:1});expect(stt.finalAudioSeconds).toBe(1);stt.close();
});

test('finalized coverage is distinct from audio submitted and interim results',async()=>{
  const stt=new DeepgramStreamingSTT('fake');await stt.start();stt.sendAudio(Buffer.alloc(96000));
  expect(stt.audioSecondsSent).toBe(1);expect(stt.finalAudioSeconds).toBe(0);
  emit(lives[0],events.Transcript,{...packet('provisoire'),is_final:false});expect(stt.finalAudioSeconds).toBe(0);
  emit(lives[0],events.Transcript,packet('final',0,0.8));expect(stt.finalAudioSeconds).toBe(0.8);
  emit(lives[0],events.Transcript,packet('',0.8,0.2));expect(stt.finalAudioSeconds).toBe(1);stt.close();
});

test('repeated words at the same segment position are appended once but new boundaries survive',async()=>{
  const stt=new DeepgramStreamingSTT('fake');const final=jest.fn();stt.onFinal=final;await stt.start();
  const first=packet('bonjour');emit(lives[0],events.Transcript,first);emit(lives[0],events.Transcript,first);
  const end=packet('bonjour',0,1,{speech_final:true,from_finalize:true});
  emit(lives[0],events.Transcript,end);emit(lives[0],events.Transcript,end);
  expect(final.mock.calls).toEqual([['bonjour',false,{fromFinalize:false,end:1}],['',true,{fromFinalize:true,end:1}]]);stt.close();
});

test('identical words spoken again at a new position are retained',async()=>{
  const stt=new DeepgramStreamingSTT('fake');const final=jest.fn();stt.onFinal=final;await stt.start();
  emit(lives[0],events.Transcript,packet('oui',0,1));emit(lives[0],events.Transcript,packet('oui',1,1));
  expect(final.mock.calls.map(c=>c[0])).toEqual(['oui','oui']);stt.close();
});

test('closed or superseded sockets cannot append late results',async()=>{
  const stt=new DeepgramStreamingSTT('fake');const final=jest.fn();stt.onFinal=final;await stt.start();
  stt.sendAudio(Buffer.alloc(96000));await stt.reconfigure({sampleRate:48000});expect(stt.audioSecondsSent).toBe(0);
  emit(lives[0],events.Transcript,packet('ancien'));expect(final).not.toHaveBeenCalled();
  stt.close();emit(lives[1],events.Transcript,packet('ferme'));expect(final).not.toHaveBeenCalled();
});

test('Finalize reports a closed transport instead of silently claiming success',async()=>{
  const stt=new DeepgramStreamingSTT('fake');expect(stt.finalize()).toBe(false);await stt.start();
  expect(stt.finalize()).toBe(true);expect(lives[0].sendFinalize).toHaveBeenCalledWith({type:'Finalize'});
  stt.close();expect(stt.finalize()).toBe(false);
});

test('no VAD events are requested and empty transcripts are not logged',async()=>{
  const log=jest.spyOn(console,'log').mockImplementation(()=>{});
  const stt=new DeepgramStreamingSTT('fake');await stt.start();
  emit(lives[0],events.Transcript,packet('',0,1));
  expect(liveOptions).not.toHaveProperty('vad_events');expect(log).not.toHaveBeenCalled();
  stt.close();log.mockRestore();
});

test('connects to nova-3 with string query params and no SDK auto-reconnect',async()=>{
  const stt=new DeepgramStreamingSTT('fake',{sampleRate:16000,language:'en'});await stt.start();
  expect(liveOptions).toMatchObject({model:'nova-3',language:'en',encoding:'linear16',sample_rate:16000,
    channels:1,interim_results:'true',smart_format:'true',endpointing:300,utterance_end_ms:1000,reconnectAttempts:0});
  stt.sendAudio(Buffer.alloc(32000));expect(lives[0].sendMedia).toHaveBeenCalledTimes(1);expect(stt.audioSecondsSent).toBe(1);
  stt.close();expect(lives[0].sendCloseStream).toHaveBeenCalledWith({type:'CloseStream'});expect(lives[0].close).toHaveBeenCalled();
  stt.sendAudio(Buffer.alloc(32000));expect(lives[0].sendMedia).toHaveBeenCalledTimes(1);
});

test('UtteranceEnd messages and post-open errors reach the callbacks',async()=>{
  const err=jest.spyOn(console,'error').mockImplementation(()=>{});
  const stt=new DeepgramStreamingSTT('fake');const ue=jest.fn();const onErr=jest.fn();
  stt.onUtteranceEnd=ue;stt.onError=onErr;await stt.start();
  emit(lives[0],events.UtteranceEnd,{last_word_end:1});expect(ue).toHaveBeenCalledTimes(1);
  const boom=new Error('boom');lives[0].emit('error',boom);expect(onErr).toHaveBeenCalledWith(boom);
  stt.close();err.mockRestore();
});

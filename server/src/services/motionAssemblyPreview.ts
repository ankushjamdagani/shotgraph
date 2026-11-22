import type { MotionComposition } from '../domain/motionComposition.js';
import type { motionSegments } from './motionAssembly.js';

export function motionAssemblyHtml(config: MotionComposition, segments: ReturnType<typeof motionSegments>, previews: Record<string, { url: string; width: number; height: number }>) {
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000}iframe{position:absolute;inset:0;border:0;width:100%;height:100%;visibility:hidden}</style></head><body><script>
  const sequence=${json(segments)}, urls=${json(previews)}, frames=new Map(), requests=new Map();let serial=0,active,playing=false;
  addEventListener('message',event=>{
    if(event.data?.channel!=='shotgraph-motion')return;
    const item=[...frames.values()].find(value=>value.frame.contentWindow===event.source);if(!item)return;
    if(event.data.type==='ready')item.resolve();
    if(event.data.type==='seeked'){const request=requests.get(event.data.requestId);if(request){clearTimeout(request.timer);requests.delete(event.data.requestId);request.resolve();}}
    if(event.data.type==='error'){item.reject(new Error(event.data.message));const request=requests.get(event.data.requestId);if(request){clearTimeout(request.timer);requests.delete(event.data.requestId);request.reject(new Error(event.data.message));}parent.postMessage(event.data,'*');}
  });
  for(const [id,source] of Object.entries(urls)){
    const frame=document.createElement('iframe');frame.title='Motion Take '+id;frame.setAttribute('sandbox','allow-scripts');frame.setAttribute('allow','autoplay');
    frame.style.width=source.width+'px';frame.style.height=source.height+'px';frame.style.transformOrigin='top left';
    const fit=()=>{const scale=Math.min(innerWidth/source.width,innerHeight/source.height);frame.style.transform='translate('+((innerWidth-source.width*scale)/2)+'px,'+((innerHeight-source.height*scale)/2)+'px) scale('+scale+')'};addEventListener('resize',fit);fit();
    let resolve,reject;const ready=new Promise((yes,no)=>{resolve=yes;reject=no});ready.catch(()=>{});
    const timer=setTimeout(()=>reject(new Error('A Motion Take did not become ready. Prepare its source and retry.')),30000);ready.finally(()=>clearTimeout(timer)).catch(()=>{});
    frames.set(id,{frame,ready,resolve,reject});frame.src=source.url;document.body.appendChild(frame);
  }
  const send=(item,type,extra={})=>item.frame.contentWindow.postMessage({channel:'shotgraph-motion',type,...extra},'*');
  window.__SHOTGRAPH_PLAY=()=>{playing=true;if(active)send(active,'play')};
  window.__SHOTGRAPH_PAUSE=()=>{playing=false;for(const item of frames.values())send(item,'pause')};
  let chain=Promise.resolve();
  window.render=t=>{
    chain=chain.catch(()=>{}).then(async()=>{
      const segment=sequence.find(s=>t>=s.startSec&&t<s.startSec+s.durationSec)||sequence[sequence.length-1];
      const item=frames.get(segment.takeId);await item.ready;
      const changed=active!==item;if(changed){for(const value of frames.values()){value.frame.style.visibility='hidden';send(value,'pause')}active=item;}
      const time=segment.trimStartSec+Math.max(0,Math.min(segment.durationSec-1/${config.fps},t-segment.startSec));
      const requestId=++serial;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{requests.delete(requestId);reject(new Error('A Motion Take did not acknowledge the requested frame.'))},30000);requests.set(requestId,{resolve,reject,timer});send(item,'seek',{time,requestId})});
      item.frame.style.visibility='visible';if(changed&&playing)send(item,'play');
    });return chain;
  };
  </script><script src="/__motion-bridge.js"></script></body></html>`;
}

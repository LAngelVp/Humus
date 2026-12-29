export class PrompterClock {
  private frame:number|null=null;private previous:number|null=null;
  constructor(private readonly request:(callback:FrameRequestCallback)=>number,private readonly cancel:(id:number)=>void){}
  play(speed:()=>number,advance:(pixels:number)=>boolean,onEnd:()=>void):void {
    if(this.frame!==null)return;
    const tick=(time:number)=>{const delta=this.previous===null?0:Math.max(0,time-this.previous)*speed()/1000;this.previous=time;
      if(!advance(delta)){this.pause();onEnd();return;}this.frame=this.request(tick);};this.frame=this.request(tick);
  }
  pause():void{if(this.frame!==null)this.cancel(this.frame);this.frame=null;this.previous=null;}
}
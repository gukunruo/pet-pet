const {app,BrowserWindow,screen,contentTracing}=require('electron')
const {mkdtempSync}=require('node:fs')
const {isAbsolute,join}=require('node:path')
const assert=require('node:assert/strict')
const {createServer,request}=require('node:http')
const {createHash}=require('node:crypto')
// 窗口会短暂出现在屏幕上：只在空闲测试显示器上明确开启。
assert.equal(process.env.PRESENTATION_PROBE,'1','须明确开启原生呈现采样')
const out=process.env.OUT
assert.ok(out&&isAbsolute(out),'OUT 须指向 mktemp 创建的绝对路径')
const probeId=process.env.RUN||'pilot'
assert.match(probeId,/^[a-z0-9-]+$/)
const fixed=process.env.FIXED==='1', hidden=false
const viewport=(process.env.SIZE||'1920x1080').split('x').map(Number)
const upstream='http://localhost:5173'
app.setPath('userData',mkdtempSync(join(out,'isolated-')))
let moduleHash
const server=createServer((req,res)=>{
  const url=new URL(req.url,upstream)
  if(url.origin!==upstream||req.method!=='GET'){res.writeHead(400).end();return}
  if(url.pathname==='/scene/diorama.ts'){
    fetch(url).then(r=>{if(!r.ok)throw new Error('diorama '+r.status);return r.text()}).then(source=>{
      moduleHash=createHash('sha256').update(source).digest('hex')
      const gate='if (avg > 24 && quality <'
      if(fixed){
        // 只改隔离窗口收到的响应，开发服务和应用的自适应画质不变。
        assert.equal(source.split(gate).length,2)
        source=source.replace(gate,'if (false && avg > 24 && quality <')
      }
      res.writeHead(200,{'Content-Type':'application/javascript'}).end(source)
    }).catch(e=>{console.error(e);res.writeHead(502).end()})
    return
  }
  const proxy=request(url,{headers:{...req.headers,host:'localhost:5173'}},up=>{
    res.writeHead(up.statusCode,up.headers)
    up.pipe(res)
  })
  proxy.on('error',err=>{console.error(err);res.writeHead(502).end()})
  proxy.end()
})
const log=o=>console.log(JSON.stringify(o))
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  app.setActivationPolicy('accessory')
  const [w,h]=viewport
  const displays=screen.getAllDisplays()
  const display=displays.filter(d=>d.workArea.width>=w&&d.workArea.height>=h)
    .sort((a,b)=>Number(a.internal)-Number(b.internal)||b.workArea.width-a.workArea.width)[0]
  assert.ok(display,'未找到完整容纳试验窗口的显示器')
  const rect=display.workArea
  const win=new BrowserWindow({
    x:rect.x+Math.round((rect.width-w)/2),y:rect.y+Math.round((rect.height-h)/2),width:w,height:h,
    show:false,frame:false,focusable:false,resizable:false,skipTaskbar:true,paintWhenInitiallyHidden:true,
    webPreferences:{backgroundThrottling:false,partition:'p2-43-memory',preload:join(__dirname,'presentation-preload.cjs'),additionalArguments:['--probe-origin='+origin]},
  })
  win.setIgnoreMouseEvents(true)
  // 显示器拓扑变化时保留现场，不移动窗口去争抢另一块屏幕。
  win.on('resize',()=>console.error('窗口内容区变化',win.getContentSize()))
  screen.on('display-added',()=>console.error('显示器加入'))
  screen.on('display-removed',()=>console.error('显示器移除'))
  screen.on('display-metrics-changed',(_event,changed,metrics)=>{
    if(changed.id===display.id)console.error('目标显示器参数变化',metrics)
  })
  const assertWindow=()=>{
    assert.equal(win.isVisible(),!hidden,'原生窗口状态错误')
    assert.equal(win.isFocused(),false,'不应抢焦点')
    assert.equal(screen.getDisplayMatching(win.getBounds()).id,display.id,'窗口不在目标显示器上')
    assert.deepEqual(win.getContentSize(),viewport,'原生内容区改变')
  }
  const wc=win.webContents
  wc.session.webRequest.onBeforeRequest((req,done)=>done({
    cancel:!req.url.startsWith(origin+'/')&&!req.url.startsWith('data:')&&!req.url.startsWith('blob:'+origin+'/'),
  }))
  wc.on('console-message',(_e,level,message)=>{if(level>=2)console.error('renderer:',message.replace(/token=[A-Za-z0-9_-]+/g,'token=[redacted]'))})
  wc.on('render-process-gone',(_ev,details)=>{console.error(details);app.exit(2)})
  const evalJS=(fn,...args)=>wc.executeJavaScript('('+fn+')('+args.map(JSON.stringify).join(',')+')')
  let recording=false
  try{
    await wc.loadURL(origin+'/?season=spring&weather=sun&minutes=600&lat=31.23&lon=121.47&tz=Asia%2FShanghai&wind=calm')
    const setup=await evalJS(async(diag)=>{
      const pause=ms=>new Promise(r=>setTimeout(r,ms))
      const end=performance.now()+25000
      while(!window.__mellow?.scene?.debug().loaded||document.querySelector('.veil')?.dataset.ready!=='true'){
        if(performance.now()>end)throw new Error('庭院未就绪')
        await pause(60)
      }
      const api=window.__mellow.scene,{renderer}=window.__mellowDiorama
      const size=()=>({viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,buffer:[renderer.domElement.width,renderer.domElement.height],quality:api.debug().quality})
      const click=async selector=>{
        for(let i=0;i<40;i++){
          const el=document.querySelector(selector)
          if(el){el.click();await pause(90);return}
          await pause(60)
        }
        throw new Error('缺少控件 '+selector)
      }
      const {shadowMap}=renderer
      let reuseCloud=false, cloud=0, skipped=0, shadow=0, shadowSkipped=0
      if(diag){
        const rawDraw=renderer.render, rawShadow=shadowMap.render
        renderer.render=function(s,...args){
          if(s.name==='CloudSeaVolume'){
            if(reuseCloud){skipped++;return}
            cloud++
          }
          return rawDraw.call(this,s,...args)
        }
        shadowMap.render=function(...args){
          if(!args[0]?.length||args[1]?.name==='CloudSeaVolume')return rawShadow.apply(this,args)
          if(!shadowMap.autoUpdate&&!shadowMap.needsUpdate)shadowSkipped++
          else if(args[0]?.length)shadow++
          return rawShadow.apply(this,args)
        }
      }
      // 单项复用是诊断条件，不是最终效果；不把它写回小院。
      const step=(mode)=>{
        reuseCloud=mode==='cloud-reuse'
        shadowMap.autoUpdate=mode!=='shadow-reuse'
      }
      const enter=async name=>{
        if(name==='studio'){
          api.setView('home')
          for(const s of ['[data-settings-trigger]','.settings [data-pane="pet"]','[data-open-studio]','.studio-manual summary'])await click(s)
          if(!document.querySelector('.studio-size input'))throw new Error('未打开手动微调')
        }else{
          if(document.querySelector('.studio-back')){
            await click('.studio-back')
            await click('.settings-done')
          }
          api.setView(name)
        }
        await pause(2800)
        const expected=name==='studio'?'close':name
        if(api.debug().camera.view!==expected)throw new Error('机位错误 '+expected)
      }
      const sample=async(label,ms,adjust)=>{
        const gaps=[], readbacks=[], pre=size(), visible=document.visibilityState
        const counts=()=>[cloud,skipped,shadow,shadowSkipped], before=counts()
        const slider=adjust?document.querySelector('.studio-size input'):null
        const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
        let tLast, start, n=0, next=0
        await new Promise(resolve=>{
          const tick=t=>{
            if(start===undefined){start=t;performance.mark(label+'-start')}
            else{
              gaps.push(t-tLast)
              if(slider&&t-start>=next&&t-start<ms-350){
                setter.call(slider,++n%2?'1.18':'0.82')
                slider.dispatchEvent(new Event('input',{bubbles:true}))
                next=t-start+250
                const intended=Number(slider.value)
                setTimeout(()=>{
                  const label=slider.closest('.studio-size')?.textContent||''
                  readbacks.push(label.includes(Math.round(intended*100)+'%')?intended:null)
                },100)
              }
            }
            tLast=t
            if(t-start>=ms){performance.mark(label+'-end');resolve()}
            else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        })
        return {label,pre,post:size(),visible,visibleEnd:document.visibilityState,gaps,actions:n,readbacks,counts:counts().map((x,i)=>x-before[i])}
      }
      window.__presentProbe={enter,sample,step,pause,size}
      return {size:size(),backend:renderer.getContext().getParameter(renderer.getContext().getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}
    },fixed)
    if(!hidden)win.showInactive()
    assertWindow()
    log({info:setup,run:probeId,fixed,hidden,moduleHash,pid:wc.getOSProcessId(),electron:process.versions.electron,chrome:process.versions.chrome,arch:process.arch,display:{size:display.size,scaleFactor:display.scaleFactor,frequency:display.displayFrequency,internal:display.internal}})
    const variants=(process.env.PLAN||'kunpeng/base').split(',').map(s=>s.split('/'))
    const duration=+(process.env.MS||4800)
    const categories=['benchmark','blink.user_timing']
    const allowed=await contentTracing.getCategories()
    log({categories:allowed.filter(c=>categories.includes(c))})
    if(!hidden){
      await contentTracing.startRecording({recording_mode:'record-until-full',included_categories:categories,excluded_categories:['*']})
      recording=true
    }
    let current=null
    for(let i=0;i<variants.length;i++){
      const [name,variant]=variants[i]
      assert.ok(['home','kunpeng','studio'].includes(name))
      assert.ok(['base','cloud-reuse','shadow-reuse','tune'].includes(variant))
      const label='p243-'+probeId+'-'+i+'-'+name+'-'+variant
      const row=await evalJS(async(name,variant,label,duration,changeView)=>{
        const p=window.__presentProbe
        p.step('base')
        if(changeView)await p.enter(name)
        else await p.pause(600)
        p.step(variant)
        await p.pause(480)
        try{return await p.sample(label,duration,name==='studio'&&variant==='tune')}
        finally{p.step('base')}
      },name,variant,label,duration,current!==name)
      current=name
      assertWindow()
      assert.equal(row.visible,'visible')
      assert.equal(row.visibleEnd,'visible')
      assert.deepEqual(row.pre.viewport,viewport)
      if(fixed){
        assert.deepEqual(row.pre.buffer,viewport.map(x=>Math.floor(x*1.5)))
        assert.deepEqual(row.post,row.pre)
        assert.equal(row.pre.quality,0)
        if(variant==='cloud-reuse')assert(row.counts[0]===0&&row.counts[1]>0)
        if(variant==='shadow-reuse')assert(row.counts[2]===0&&row.counts[3]>0)
      }
      assert(row.gaps.length>duration/60,'动画样本不足')
      if(variant==='tune')assert(row.actions>4&&row.readbacks.includes(0.82)&&row.readbacks.includes(1.18),'体型标签未响应滑杆')
      log({index:i,name,variant,...row})
    }
  }finally{
    win.hide()
    if(recording)log({trace:await contentTracing.stopRecording(join(out,probeId+'.trace.json'))})
    win.destroy()
    server.close()
  }
}
const deadline=setTimeout(()=>{console.error('测试超时');app.exit(3)},160000)
app.whenReady().then(run).then(()=>{clearTimeout(deadline);app.quit()},e=>{console.error(e);app.exit(1)})

"""Local Chromium integration tests. All external requests are intercepted. No account needed."""
import base64
import json
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent
PHOTO = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
FILE = {"name":"测试照片.jpg","mimeType":"application/octet-stream","buffer":PHOTO}
IMAGE = "data:image/png;base64," + base64.b64encode(PHOTO).decode()
VIDEO_IDS=["wan-3.0","minimax-h3","happywan","agnes-video-2.5"]
MODELS = ["vision","chat-pro","gemini-flash","gemini-image","nano-banana-pro","gpt-image-1","gpt-6.3-astra",*VIDEO_IDS]
ANSWER = "## 分镜建议\n\n**镜头方向**\n\n```text\n"+"雾气翻涌，镜头向前。"*10+"\n```\n\n"+"\n\n".join(f"### 场景 {i}\n\n慢慢推近，保留天空层次，主体保持清晰。" for i in range(19))
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

def media(path,video,seconds):
    cmd=["ffmpeg","-loglevel","error","-f","lavfi","-i"]
    if video:
        cmd += ["color=c=blue:s=128x72:r=10","-an","-c:v","libx264","-pix_fmt","yuv420p"]
    else:
        cmd += ["anullsrc=r=8000:cl=mono"]
    subprocess.run([*cmd,"-t",str(seconds),"-y",str(path)],check=True)

def mock(route):
    req=route.request
    url=urlparse(req.url)
    path=url.path
    origin={"access-control-allow-origin":"*"}
    if url.hostname=="results.invalid":
        route.fulfill(status=200,headers=origin,content_type="image/png" if path.endswith("png") else "video/mp4",
                      body=PHOTO if path.endswith("png") else movie.read_bytes())
        return
    payload=req.post_data_json if req.post_data else {}
    traffic.append((url,payload,req.headers.get('authorization','')))
    def respond(data,code=200):
        route.fulfill(status=code,headers=origin,json=data)
    def stream(parts):
        body="\r\n\r\n".join("data: "+json.dumps(v,ensure_ascii=False) for v in parts)
        route.fulfill(status=200,headers=origin,content_type="text/event-stream",body=body)
    if path.endswith('/models'):
        respond({"data":[{"id":m} for m in MODELS],"models":[{"name":"models/"+m} for m in MODELS]})
    elif path.endswith('/responses'):
        if payload['input'][-1]['content']=='JSON':
            respond({'output':[{'type':'message','content':[{'type':'output_text','text':'第二次回答'}]}]})
        else:
            stream([{'type':'response.output_text.delta','delta':'第一次回答'},
                    {'type':'response.completed','response':{'output_text':'第一次回答'}}])
    elif path.endswith('/chat/completions'):
        if payload['model']=='bad-model':
            respond({"error":{"message":"no route"}},403)
        elif payload['model']=='chat-pro':
            stream([{"choices":[{"delta":{"content":text}}]} for text in [ANSWER[:35],ANSWER[35:]]])
        else:
            respond({"choices":[{"message":{"content":"识别完成"}}]})
    elif path.endswith(":streamGenerateContent"):
        part={"inlineData":{"mimeType":"image/png","data":IMAGE.split(',')[-1]}} if 'image' in path else {"text":"文件分析完成"}
        stream([{"candidates":[{"content":{"parts":[part]}}]}])
    elif path.endswith('/images/generations'):
        respond({"data":[{"b64_json":IMAGE.split(',')[-1]}]})
    elif path.endswith('getAPIKeyCredits'):
        respond({"code":0,"data":{"credits":123456}})
    elif path.endswith('/api/usage/token/'):
        respond({"code":True,"data":{"total_granted":1000,"total_used":250,"total_available":750}})
    elif path.endswith('/api/status'):
        respond({"data":{}})
    elif path.endswith('/api/generate'):
        job=str(len(traffic));video=payload['model'] in VIDEO_IDS
        jobs[job]=video
        if payload["prompt"]=="立即":
            respond(result(job))
        elif payload["prompt"]=="拒绝":
            respond({"status":"violation","error":"blocked"},400)
        else:
            respond({"id":job,"status":"running","progress":5})
    elif path.endswith('/api/result'):
        job=parse_qs(url.query)['id'][0]
        respond(result(job))
    else:
        errors.append('Unexpected URL '+req.url);route.abort()
def result(job):
    return {"id":job,"status":"succeeded","results":[{"url":"https://results.invalid/file."+("mp4" if jobs[job] else "png")}],"usage":{"credits":45}}

def last(path):
    return next(entry for entry in reversed(traffic) if entry[0].path.endswith(path))
def check(cond,label):
    assert cond,label
    print("✓",label,flush=True)

def start(browser,width=360,height=800):
    ctx=browser.new_context(viewport=dict(width=width,height=height),has_touch=width<600,is_mobile=width<600,locale='zh-CN',service_workers='block',permissions=['clipboard-read','clipboard-write'])
    ctx.route("https://**/*",mock)
    p=ctx.new_page()
    p.on('pageerror',lambda e:errors.append(e.stack))
    p.on('dialog',lambda d:d.accept())
    p.set_default_timeout(4200)
    p.goto(site)
    return p

def configure(p):
    q=p.locator
    q('#connectionBtn').click()
    q('#apiKey').fill("test-grsai-local")
    q('#queryKeyUsageBtn').click()
    expect(q('#keyUsageResult')).to_contain_text('123,456')
    q('#grsaiNode').select_option('global')
    q('[data-tab=models]').click()
    q('#modelsBtn').click()
    expect(q('#modelSelect')).to_have_value('vision')
    q('#testBtn').click()
    expect(q('#status')).to_contain_text("连接成功")
    q('#manualModel').fill("custom")
    q('#modelSelect').select_option('chat-pro')
    expect(q('#manualModel')).to_have_value("")
    q('#applySettings').click()
    check(last('/models')[0].hostname=='grsaiapi.com','Grsai 余额、国内与全球节点、获取与手动切回列表模型')

def send(p,text):
    p.locator('#prompt').fill(text)
    p.locator('#sendBtn').click()
    expect(p.locator('#sendBtn')).to_be_enabled(timeout=9000)
    if p.locator('#sendWarning').is_visible():
        raise AssertionError(p.locator('#sendWarning').inner_text())

def chat(p):
    q=p.locator
    check(p.evaluate("new Set([...document.querySelectorAll('[id]')].map(el=>el.id)).size===document.querySelectorAll('[id]').length"),'页面 ID 唯一')
    before_example=len(traffic)
    q('[data-example=photo]').click()
    check('镜头' in q('#prompt').input_value() and len(traffic)==before_example,'示例不触发请求')
    configure(p)
    q('#imageFiles').set_input_files(dict(name='不可读.jpg',mimeType='image/jpeg',buffer=b'invalid'))
    expect(q('#dismissFailedPhoto')).to_be_visible()
    n=len(traffic)
    q('#sendBtn').click()
    check(q('#sendWarning').is_visible() and len(traffic)==n,'不把失败的图片提问作为纯文字发送')
    with p.expect_file_chooser() as uploader:
        q('#attachBtn').click()
    uploader.value.set_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    q('#attachPreview img').click()
    expect(q('#imageLightbox')).to_be_visible()
    p.evaluate('''()=>{
        const img=document.getElementById('lightboxImage');
        for (const [type,id,x] of [['pointerdown',1,30],['pointerdown',2,110],['pointermove',2,230]]){
          img.dispatchEvent(new PointerEvent(type,{pointerId:id,clientX:x,clientY:80,pointerType:'touch'}));
        }
    }''')
    check(p.evaluate("lightboxImage.style.transform.includes('scale(2.5)')&&visualViewport.scale===1&&document.body.style.overflow==='hidden'"),'双指手势只缩放预览图')
    q('#lightboxClose').click()
    send(p,'识别图片')
    u,body,key=last('/chat/completions')
    check(body["messages"][-1]["content"][1]["image_url"]["url"]==IMAGE and key=='Bearer test-grsai-local','安卓空白或通用 MIME 图片预览、弹窗和视觉请求')
    expect(q('.md-heading').first).to_be_visible()
    expect(q('#chatQuickNav')).to_be_visible()
    q('.block-copy').first.click()
    check(p.evaluate("navigator.clipboard.readText()")=="雾气翻涌，镜头向前。"*10,"提示词复制与换行")
    q('.msg-actions button').first.click()
    check(p.evaluate("navigator.clipboard.readText()")==ANSWER,"流式回复完整复制")
    q('.msg.assistant .msg-favorite').first.click()
    q('#chatQuickNav select').select_option('0')
    p.wait_for_timeout(480)
    check(p.evaluate("document.documentElement.scrollWidth<=innerWidth && scrollY<400"),"长文目录跳转、无横向溢出")
    q('[data-jump=latest]').click()
    p.wait_for_timeout(650)
    check(p.evaluate("scrollY+innerHeight>=document.body.scrollHeight-18"),"返回最新消息")
    q('#prompt').fill('这是一条草稿')
    q('#imageFiles').set_input_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    q('#imageViewBtn').click()
    expect(q('#contextModel')).to_have_text('nano-banana-pro')
    check(q('#prompt').input_value()=='' and not q('#attachPreview img').count(),'图片工作区独立模型与草稿')
    q('#imageFiles').set_input_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    q('#aspectRatio').select_option('9:16')
    q('#imageSize').select_option('2K')
    send(p,'改成清晨')
    body=last('/api/generate')[1]
    check(body['images']==[IMAGE] and body['aspectRatio']=='9:16' and body['imageSize']=='2K','Nano Banana 参考图及尺寸、异步查询')
    q('.image-result img').first.click()
    with p.expect_download():
        q('#lightboxDownload').click()
    q('#lightboxCloseBottom').click()
    q('.image-result button').filter(has_text='继续修改').first.click()
    send(p,'立即')
    check(last('/api/generate')[1]['images']==['https://results.invalid/file.png'],'成品下载与继续修改')
    q('.image-result button').filter(has_text='图生视频').first.click()
    expect(q('#videoImagePreview img')).to_be_visible()
    q('#videoImageClearBtn').click()
    q('#chatViewBtn').click()
    expect(q('#contextModel')).to_have_text('chat-pro')
    check(q('#prompt').input_value()=='这是一条草稿' and q('#attachPreview img').count()==1,'图片转视频、跨会话返回后模型及附件恢复')
    q('#attachPreview button').first.click()
    q('#documentFiles').set_input_files({"name":"input.txt","mimeType":"text/plain","buffer":b"HELLO-TXT"})
    expect(q('.file-chip')).to_be_visible()
    send(p,'读文档')
    check('HELLO-TXT' in last('/chat/completions')[1]['messages'][-1]['content'],'文本文件随消息发送')
    q('#documentFiles').set_input_files({"name":"input.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.7"})
    expect(q('#contextModel')).to_have_text('gemini-flash')
    send(p,'读 PDF')
    check(last(':streamGenerateContent')[1]['contents'][-1]['parts'][1]['inlineData']['mimeType']=='application/pdf','切换 Gemini 及 PDF 请求')
    q('#screenViewBtn').click()
    q('#screenUploadInput').set_input_files(FILE)
    expect(q('#screenImagePreview')).to_be_visible()
    q('#screenAskBtn').click()
    expect(q('#sendBtn')).to_be_enabled()
    check(last(':streamGenerateContent')[1]['contents'][-1]['parts'][1]['inlineData']['mimeType']=='image/png','屏幕助手被动问答，原始类型正确')
    q('#screenViewBtn').click()
    n=len(traffic)
    with p.expect_file_chooser() as picker:
        q('#pickAndAsk').click()
    picker.value.set_files(FILE)
    expect(q('#chatWorkspace')).to_be_visible()
    expect(q('#sendBtn')).to_be_enabled()
    check(len(traffic)==n+1,'直接分析仅提交一次用户选中的截图')
    q('#connectionBtn').click()
    q('[data-tab=data]').click()
    for sel in ['#backupDataBtn','#exportCurrentBtn','#exportAllBtn','#exportSettingsBtn']:
        with p.expect_download() as info:
            q(sel).click()
        text=Path(info.value.path()).read_text()
        if sel=='#backupDataBtn':
            backup=text
        if sel=='#exportSettingsBtn':
            settings=text
        assert all(term not in text for term in ['test-grsai-local','data:image/','HELLO-TXT','https://results.invalid/file.png'])
    check(len(json.loads(backup)['favorites'])==1,'收藏、会话与设置导出，排除密钥与图片、原文件数据')
    q('#importSettingsFile').set_input_files(dict(name='settings.json',mimeType='application/json',buffer=settings.encode()))
    expect(q('#status')).to_contain_text('设置恢复成功')
    q('#restoreDataFile').set_input_files(dict(name='backup.json',mimeType='application/json',buffer=backup.encode()))
    expect(q('#status')).to_contain_text('合并成功')
    q('#applySettings').click()
    p.reload()
    check(q('#contextModel').inner_text()=='gemini-flash' and p.evaluate("!JSON.stringify(localStorage).includes('data:image')"),'资料合并、刷新、恢复配置和本机隐私')
    q('#sessionOpenBtn').click()
    q('#favoritesViewBtn').click()
    expect(q('.favorite-item')).to_be_visible()
    q('#favoritesViewBtn').click()
    q('#sessionSearch').fill('识别图片')
    expect(q('.session-hit').first).to_be_visible()
    q('#sessionSearch').fill('')
    q('#sessionCloseBtn').click()
    q('#mobileNew').click()
    q('#sessionOpenBtn').click()
    q('.session-item.active .more').click()
    q('.session-item.active .session-mini').nth(1).click()
    q('#archivedViewBtn').click()
    expect(q('.session-item.archived')).to_be_visible()
    q('.session-item.archived .more').click()
    q('.session-item.archived .session-mini').nth(1).click()
    q('#archivedViewBtn').click()
    q('#sessionCloseBtn').click()
    check(not p.evaluate('sessions.some(s=>s.archivedAt)'),"会话搜索、收藏夹、归档和恢复")

def video(p):
    q=p.locator
    p.reload()
    q('#videoViewBtn').click()
    q('#videoImageFiles').set_input_files({'name':'坏图.jpg','mimeType':'image/jpeg','buffer':b'bad file'})
    expect(q('#videoImageFeedback')).to_be_visible()
    check(q('#videoGenerateBtn').is_disabled(),'拒绝坏图后阻止误发纯文本视频')
    with p.expect_file_chooser() as pick:
        q('#videoImagePickBtn').click()
    pick.value.set_files([FILE,FILE])
    expect(q('#videoImagePreview img')).to_have_count(2)
    q('#videoImagePreview button').first.click()
    q('#videoImagePreview img').click()
    q('#lightboxClose').click()
    check(q('#videoImagePreview img').count()==1,'视频多图预览、逐张移除、放大')
    q('#audios').set_input_files(tmp/'long.wav')
    expect(q('#mediaNote')).to_contain_text('不能超过')
    check(q('#videoGenerateBtn').is_disabled(),'过长音频拦截')
    q('#audios').set_input_files(tmp/'sound.wav')
    expect(q('#sounds audio')).to_be_visible()
    q('#videos').set_input_files(movie)
    expect(q('#videoInputs')).to_be_enabled()
    if q('#mediaNote').inner_text():
        print('Media error',q('#mediaNote').inner_text(),flush=True)
    expect(q('#clips video')).to_be_visible()
    q('#videos').set_input_files(tmp/'long.mp4')
    expect(q('#mediaNote')).to_contain_text('总时长')
    q('#mediaNote button').click()
    check(q('#clips video').count()==1,'参考视频合计时长拦截和保留已选素材')
    q('#videoPrompt').fill('立即')
    q('#videoAspect').select_option('9:16')
    q('#videoDuration').select_option('2')
    q('#videoSeed').fill('0')
    q('#videoGenerateBtn').click()
    expect(q('#videoOutput video')).to_be_visible()
    body=last('/api/generate')[1]
    check(body['images']==[IMAGE] and len(body['audios'])==1 and body['videos'][0]['url'].startswith('data:video/mp4') and body['seed']==0 and body['duration']==2 and 'firstFrame' not in body and body['replyType']=='async','多模态 WAN 载荷和同步完成结果')
    with p.expect_download():
        q('#videoOutput a').last.click()
    check(True,'视频下载')
    q('#refFrames').click()
    q('#firstFrame').set_input_files(FILE)
    expect(q('#firstPreview img')).to_be_visible()
    q('#lastFrame').set_input_files(FILE)
    expect(q('#lastPreview img')).to_be_visible()
    q('#videoPrompt').fill('镜头推进')
    q('#videoGenerateBtn').click()
    expect(q('#videoOutput')).to_contain_text('5%')
    data=last('/api/generate')[1]
    check(data['firstFrame']==IMAGE==data['lastFrame'] and 'audios' not in data and 'images' not in data and 'videos' in data,'首尾帧互斥，保留参考视频')
    posts=sum(u.path.endswith('/api/generate') for u,_,_ in traffic)
    p.reload()
    q('#jobsOpen').click()
    q('#jobList button').filter(has_text='继续查询').first.click()
    expect(q('#videoOutput video')).to_be_visible()
    check(sum(u.path.endswith('/api/generate') for u,_,_ in traffic)==posts,'刷新后按原 ID 恢复任务，只查不重发')
    q('#videoConfig').click()
    q('#videoSource').select_option('own')
    q('#videoBaseUrl').select_option('https://grsai.dakka.com.cn')
    q('#videoApiKey').fill('video-own-key')
    q('#applySettings').click()
    q('#videoPrompt').fill('拒绝')
    q('#videoGenerateBtn').click()
    expect(q('#videoStatus')).to_contain_text('未通过审核')
    check(last('/api/generate')[2]=='Bearer video-own-key' and 'video-own-key' not in p.evaluate('JSON.stringify(localStorage)'),'独立视频 Key、违规失败反馈和不记住密钥')
    q('#videoPrompt').fill('正常纯文字')
    q('#videoGenerateBtn').click()
    expect(q('#videoOutput video')).to_be_visible(timeout=7000)
    check('images' not in last('/api/generate')[1] and last('/api/result')[2]=='Bearer video-own-key','纯文字 WAN 和轮询权限一致')

def other(p):
    q=p.locator
    configure(p)
    q('#screenViewBtn').click()
    p.evaluate('''()=>{
      const canvas=document.createElement('canvas');canvas.width=200;canvas.height=100;
      window.fakeScreen=canvas;const ctx=canvas.getContext('2d');
      navigator.mediaDevices.getDisplayMedia=async()=>{
        const stream=canvas.captureStream(12);window.mockTrack=stream.getTracks()[0];
        ctx.fillStyle='red';ctx.fillRect(0,0,200,100);return stream
      };
      document.getElementById('shareDesktop').hidden=false;
    }''')
    count=len(traffic)
    q('#shareDesktop').click()
    expect(q('#screenImagePreview')).to_be_visible()
    first=q('#screenImagePreview').get_attribute('src')
    p.evaluate("()=>{const c=fakeScreen.getContext('2d');c.fillStyle='green';window.ticker=setInterval(()=>c.fillRect(0,0,200,100),130)}")
    p.wait_for_function("first=>document.getElementById('screenImagePreview').src!==first",arg=first,timeout=6000)
    q('#shareDesktop').click()
    p.evaluate('clearInterval(ticker)')
    check(len(traffic)==count and p.evaluate("mockTrack.readyState==='ended'"),'模拟屏幕流每 3 秒更新，不自动提交，停止后释放轨道')
    q('#imageViewBtn').click()
    q('#chatContext').click()
    q('#modelSelect').select_option('gpt-image-1')
    q('#applySettings').click()
    send(p,'立即')
    check(last('/api/generate')[1]['aspectRatio']=='1024x1024','Grsai GPT Image 文生图')
    q('#jobsOpen').click()
    q('#jobList button').filter(has_text='取回图片').first.click()
    expect(q('.image-result')).to_have_count(2)
    check('result' in traffic[-1][0].path,'已完成图片按 ID 取回')
    q('#chatContext').click()
    q('#apiMode').select_option('v1beta')
    q('#modelSelect').select_option('gemini-image')
    q('#applySettings').click()
    send(p,'原生出图')
    expect(q('.image-result')).to_have_count(3)
    check('/v1beta/models/' in last(':streamGenerateContent')[0].path,'Grsai 原生 Gemini 图像响应')
    q('#connectionBtn').click()
    q('#activeProvider').select_option('momo')
    check(q('#apiKey').input_value()=='','服务商密钥隔离')
    q('#apiKey').fill('test-momo-local')
    q('#queryKeyUsageBtn').click()
    expect(q('#keyUsageResult')).to_contain_text('¥3.75')
    q('#keyTotalRmbInput').fill('10')
    q('#keyTotalRmbInput').blur()
    expect(q('#keyUsageResult')).to_contain_text('¥7.50')
    q('[data-tab=models]').click()
    q('#apiMode').select_option('chat')
    q('#modelsBtn').click()
    expect(q('#modelSelect')).to_have_value('vision')
    q('#applySettings').click()
    q('#imageFiles').set_input_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    send(p,'')
    u,body,key=last('/chat/completions')
    check('momo' in u.hostname and key=='Bearer test-momo-local' and body['messages'][-1]['content'][1]['image_url']['url']==IMAGE,'Momo 人民币校准和无文字读图')
    for mode in ['v1beta','v1','images']:
        q('#chatContext').click()
        q('#apiMode').select_option(mode)
        q('#modelsBtn').click()
        expect(q('#modelsBtn')).to_be_enabled()
        q('#manualModel').fill('gemini-image' if mode!='images' else 'gpt-image-1')
        q('#applySettings').click()
        send(p,'图片测试')
        if mode!='images':
            assert last('streamGenerateContent')[0].path.startswith('/'+mode+'/models/')
        else:
            assert last('/images/generations')[1]['size']=='1024x1024'
    check(q('.image-result').count()==6,'Momo Gemini v1、v1beta 和 OpenAI 图片接口')
    q('#connectionBtn').click()
    q('#activeProvider').select_option('grsai')
    check(q('#apiKey').input_value()=='test-grsai-local' and q('#modelSelect').input_value()=='gemini-image','切回 Grsai 恢复节点和会话模型')
    q('[data-tab=models]').click()
    q('#apiMode').select_option('chat')
    q('#manualModel').fill('bad-model')
    q('#applySettings').click()
    send(p,'触发报错')
    expect(q('.request-progress.failed').last).to_be_visible()
    check(q('#sendBtn').is_enabled(),'接口异常显示反馈并解除发送锁')
    q('#clearBtn').click()
    check(q('.msg').count()==0,'清空当前对话')
    q('#newSessionBtn').click()
    q('.session-item.active .more').click()
    q('.session-item.active .session-mini').last.click()
    check(q('.session-item').count()==1,'新建及删除会话')

def migration(p):
    # Documents in the old storage shape, with more items than the former silent caps.
    p.evaluate("""()=>{
      const cfg={apiMode:'chat',modelChoices:{chat:{manual:true,id:'legacy-chat'}}};
      const sessions=Array.from({length:44},(_,i)=>({id:'id'+i,title:'会话'+i,config:cfg,messages:[]}));
      sessions[0].messages=Array.from({length:106},(_,i)=>({id:'m'+i,role:i%2?'assistant':'user',content:'第'+i+'条'}));
      localStorage.clear();
      localStorage.setItem('momo_ai_studio_sessions_v15',JSON.stringify({sessions,activeSessionId:'id0'}));
    }""")
    p.reload()
    check(p.locator('.session-item').count()==44 and p.locator('.msg').count()==106 and p.locator('#contextModel').inner_text()=='legacy-chat','恢复 44 个会话、106 条消息及旧模型')
    for width in [320,360,390,768,1024,1440]:
        p.set_viewport_size(dict(width=width,height=830))
        for view in ['chat','video','screen']:
            p.evaluate('v=>setWorkspace(v)',view)
            assert p.evaluate('document.documentElement.scrollWidth===innerWidth'),(width,view)
    check(True,'320 至 1440 像素多视口无整页横向溢出')

def stable_stream(p,native=False):
    q=p.locator
    if native:
        q('#chatContext').click()
        q('#apiMode').select_option('v1beta')
        q('#modelSelect').select_option('gemini-flash')
        q('#applySettings').click()
    # Send real SSE bytes in stages. Even a manual jump should not re-enable following.
    p.evaluate("""native=>{
        const old=window.fetch;
        window.fetch=(url,init)=>{
          if(!/chat\\/completions|:streamGenerateContent/.test(url))return old(url,init);
          window.fetch=old;
          return Promise.resolve(new Response(new ReadableStream({start(c){
            window.feed=function(text){
              const data=native?{candidates:[{content:{parts:[{text}]}}]}:{choices:[{delta:{content:text}}]};
              c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(data)+'\\n\\n'));
            };
            window.endStream=()=>c.close();
          }}),{headers:{'Content-Type':'text/event-stream'}}));
        };
    }""",native)
    q('#prompt').fill('长回复阅读测试')
    q('#sendBtn').click()
    expect(q('#sendBtn')).to_be_disabled()
    def unchanged(part):
        p.wait_for_timeout(130)
        pos=p.evaluate('scrollY')
        p.evaluate('s=>feed(s)',part)
        p.wait_for_timeout(180)
        assert abs(p.evaluate('scrollY')-pos)<2,(pos,p.evaluate('scrollY'))
    unchanged('## 开场\n\n'+('从花丛缓慢推近。'*6+'\n\n')*18)
    unchanged('~~~text\n风吹花海\n\n保持机位')
    unchanged('不变。\n~~~\n\n## 下个镜头\n\n')
    p.evaluate("window.scrollBy(0,460);window.readBlock=document.querySelector('.msg.assistant:last-child .md-heading')")
    unchanged(ANSWER*3)
    pos=p.evaluate('scrollY')
    q('[data-jump=latest]').click()
    unchanged(ANSWER)
    end=p.evaluate('scrollY')
    assert end>pos+100
    p.evaluate("endStream()")
    expect(q('#sendBtn')).to_be_enabled()
    p.wait_for_timeout(180)
    assert abs(p.evaluate('scrollY')-end)<2
    check(p.evaluate("readBlock.isConnected") and q('.msg.assistant').last.locator('code').first.inner_text()=='风吹花海\n\n保持机位不变。',('Gemini' if native else 'Chat')+' 流式长回答、手动滚动、点最新后续写和结束时阅读位置稳定')
    q('.msg.assistant').last.locator('.md-block .video-text').first.click()
    check(q('#videoPrompt').input_value()=='风吹花海\n\n保持机位不变。','提示词段落一键转视频草稿')
    q('#chatViewBtn').click()

def video_models(p):
    q=p.locator
    q('#videoViewBtn').click()
    choose=lambda key:q('[data-video-model="'+key+'"]').click()
    def submit():
        q('#videoPrompt').fill('立即')
        q('#videoGenerateBtn').click()
        expect(q('#videoOutput video')).to_be_visible(timeout=6500)
        expect(q('#videoGenerateBtn')).to_be_enabled()
        return last('/api/generate')[1]
    def file(selector,files):
        q(selector).set_input_files(files)
        expect(q('#videoInputs')).to_be_enabled()
    assert q('#videoModels button').count()==4
    choose('happywan')
    q('#videoDuration').select_option('45')
    q('#videoAspect').select_option('adaptive')
    q('#generateAudio').uncheck()
    file('#videoImageFiles',[dict(FILE,name='照片'+str(i)+'.png') for i in range(50)])
    expect(q('#videoImagePreview img')).to_have_count(50)
    file('#videos',tmp/'long.mp4')
    file('#audios',tmp/'long.wav')
    q('.thumb-order').first.select_option('2')
    check(q('#videoImagePreview img').nth(2).get_attribute('alt')=='照片0.png','参考图可调整顺序')
    r=submit()
    check(r['model']=='happywan' and r['duration']==45 and r['aspectRatio']=='adaptive' and r['audio'] is False and len(r['images'])==50 and r['audios'] and r['videos'],'HappyWan 50 张参考图、45 秒、自适应和静音')
    choose('wan-3.0')
    check(q('#videoGenerateBtn').is_disabled() and q('#mediaConflict').is_visible(), '换模型保留素材，超限时阻止误发')
    choose('happywan')
    q('#useEndpoints').click()
    r=submit()
    check(r['firstFrame']==r['lastFrame']==IMAGE and not {'videos','images','audios'}.intersection(r),'HappyWan 首尾帧排除音视频和图组')
    choose('minimax-h3')
    q('#firstPreview button').click()
    check(q('#videoGenerateBtn').is_disabled() and q('#clipPanel').is_hidden(),'MiniMax H3 两帧必填，禁止参考视频')
    file('#firstFrame',FILE)
    q('#swapFrames').click()
    q('#videoDuration').select_option('15')
    q('#videoResolution').select_option('1080p')
    q('#videoAspect').select_option('portrait')
    q('#promptSkill').uncheck()
    r=submit()
    check(r['model']=='minimax-h3' and r['promptSkill'] is False and r['duration']==10 and r['aspectRatio']=='portrait' and 'audio' not in r and 'videos' not in r,'MiniMax H3 竖屏、提示优化及 1080p 时长约束')
    q('#refMix').click()
    q('#videoImageClearBtn').click()
    file('#videoImageFiles',FILE)
    q('#videoResolution').select_option('768p')
    r=submit()
    check(r['resolution']=='768p' and r['images']==[IMAGE] and len(r['audios'])==1 and 'videos' not in r,'MiniMax 768p 图片与音频')
    choose('agnes-video-2.5')
    q('#videoResolution').select_option('2k')
    q('#videoDuration').select_option('4')
    q('#clips input[type=number]').fill('15')
    check(q('#videoGenerateBtn').is_disabled(),'Agnes 禁止超过片长的起点')
    q('#clips input[type=number]').fill('3')
    q('#clips input[type=checkbox]').check()
    r=submit()
    check(r['model']=='agnes-video-2.5' and r['resolution']=='2k' and r['videos'][0]['startSeconds']==3 and r['videos'][0]['requireAudio']=='true' and 'promptSkill' not in r,'Agnes 2K、分段起点和音轨要求')
    q('#shotEditor summary').click()
    q('#addShot').click()
    q('.shot-row textarea').first.fill('雨滴')
    q('.shot-row select').first.select_option('缓慢推进')
    assert q('#videoGenerateBtn').is_disabled()
    q('#addShot').click()
    q('.shot-row textarea').last.fill('停在叶尖')
    q('#videoPrompt').fill('下雨了')
    q('#videoGenerateBtn').click()
    expect(q('#backgroundVideo')).to_be_visible()
    q('#backgroundVideo').click()
    r=last('/api/generate')[1]
    check('0–3 秒' in r['prompt'] and '3–4 秒' in r['prompt'] and '缓慢推进' in r['prompt'], '按秒编排镜头，时间轴附入提示词')
    q('#resetShots').click()
    choose('happywan')
    r=submit()
    assert r['model']=='happywan' and r['duration']==45 and list(r['videos'][0])==['url']
    p.wait_for_function("runningJobs.size===0",timeout=7000)
    check(p.evaluate("taskList('video').slice(0,2).every(t=>t.status==='succeeded')") and 'HappyWan' in q('#videoStatus').inner_text(),'后台并行，前一任务完成不会覆盖新预览')
    q('#videoHistory .reuse-job').nth(1).click()
    check(q('#videoResolution').input_value()=='2k' and q('#videoPrompt').input_value().startswith('下雨了'),'恢复视频模型和分镜，不自动提交')
    q('#videoDuration').select_option('11')
    p.reload()
    q('#videoViewBtn').click()
    check(q('#videoDuration').input_value()=='11' and 'Agnes' in q('#activeVideoName').inner_text() and not p.evaluate("/data:(image|video|audio)/.test(JSON.stringify(localStorage))"),'保存选中的视频模型和时长，排除参考素材')

def extras(p):
    q=p.locator
    q('#chatViewBtn').click()
    q('#chatContext').click()
    q('#apiMode').select_option('chat')
    q('#modelSelect').select_option('gpt-6.3-astra')
    q('#historyDepth').select_option('0')
    q('#responseAPI').select_option('responses')
    q('#applySettings').click()
    q('#imageFiles').set_input_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    send(p,'看图')
    r=last('/responses')[1]
    check(r['store']==False and len(r['input'])==1 and r['input'][0]['content'][1]=={'type':'input_image','image_url':IMAGE} and q('.msg.assistant').last.locator('p').inner_text()=='第一次回答','Responses 视觉流、无上下文和去重')
    q('#chatContext').click()
    q('#historyDepth').select_option('6')
    q('#applySettings').click()
    send(p,'JSON')
    check(len(last('/responses')[1]['input'])==7 and q('.msg.assistant').last.locator('p').inner_text()=='第二次回答','Responses JSON 和最近三轮上下文')
    q('#documentFiles').set_input_files([tmp/'sound.wav',movie])
    expect(q('#contextMode')).to_have_text('Gemini 原生')
    expect(q('#sendBtn')).to_be_enabled()
    send(p,'听写并分析画面')
    parts=last(':streamGenerateContent')[1]['contents'][-1]['parts']
    check([m['inlineData']['mimeType'] for m in parts[1:]]==['audio/wav','video/mp4'],'原生 Gemini 发送内联音视频')
    q('#imageViewBtn').click()
    def model(name):
        q('#chatContext').click()
        q('#modelSelect').select_option(name)
        q('#applySettings').click()
    model('nano-banana-3')
    q('#aspectRatio').select_option('1:8')
    q('#advancedImage').click()
    q('#nanoAction').select_option('layers')
    q('#closeRender').click()
    n=len(traffic)
    q('#prompt').fill('拆层')
    q('#sendBtn').click()
    check(q('#sendWarning').is_visible() and len(traffic)==n,'Nano Banana 3 拆层缺图不发送')
    q('#imageFiles').set_input_files(FILE)
    expect(q('#attachPreview img')).to_be_visible()
    send(p,'拆层')
    r=last('/api/generate')[1]
    check('独立图层' in r['prompt'] and r['aspectRatio']=='1:8' and 'quality' not in r,'官方目录手选 Nano Banana 3 拆层与超长比例')
    model('gpt-image-2.6')
    q('#aspectRatio').select_option('9:16')
    q('#advancedImage').click()
    q('#renderFormat').select_option('svg')
    q('#renderBackground').select_option('transparent')
    q('#closeRender').click()
    send(p,'立即')
    r=last('/api/generate')[1]
    check(r['outputFormat']=='svg' and r['background']=='transparent' and r['aspectRatio']=='9:16' and 'imageSize' not in r,'GPT Image 2.6 透明 SVG，使用比例值')
    model('gpt-image-2.6-flare')
    q('#imageSize').select_option('4K')
    q('#advancedImage').click()
    q('#renderQuality').select_option('max')
    q('#renderFormat').select_option('gif')
    assert q('#renderFormat option[value=svg]').count()==0
    q('#closeRender').click()
    send(p,'立即')
    r=last('/api/generate')[1]
    check(r['outputFormat']=='gif' and r['quality']=='max' and r['aspectRatio']=='2160x3840' and 'background' not in r,'Flare 竖图 4K 像素换算及 GIF 画质，选项隔离')
    q('#advancedImage').click()
    q('#usePixels').check()
    q('#pixelWidth').fill('123')
    q('#closeRender').click()
    expect(q('#renderError')).not_to_be_empty()
    q('#pixelWidth').fill('1600')
    q('#pixelHeight').fill('960')
    q('#closeRender').click()
    send(p,'立即')
    check(last('/api/generate')[1]['aspectRatio']=='1600x960','自定义画布尺寸校验与提交')
    model('nano-banana-2-4k-cl')
    check(q('#imageSize').input_value()=='4K' and q('#imageSize option').count()==1 and q('#advancedImage').is_hidden(),'固定分辨率的 Nano Banana 渠道')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        tmp=Path(tmp)
        movie=tmp/'one.mp4'
        media(movie,True,1)
        media(tmp/'sound.wav',False,1)
        media(tmp/'long.wav',False,16)
        media(tmp/'long.mp4',True,15)
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        site=f'http://127.0.0.1:{server.server_port}/'
        b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox'])
        jobs={};errors=[];traffic=[]
        p=start(b)
        try:
            configure(p)
            stable_stream(p)
            stable_stream(p,True)
            video_models(p)
            extras(p)
            p.context.close()
            p=start(b)
            chat(p)
            video(p)
            p.context.close()
            p=start(b,1280,820)
            other(p)
            migration(p)
            check(not errors,'无脚本异常')
        finally:
            if errors: print(errors)
            if os.getenv('SCREENSHOT'):p.screenshot(path=os.environ['SCREENSHOT'])
            b.close()
            server.shutdown()

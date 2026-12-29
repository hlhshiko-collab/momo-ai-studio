"""Check v20 web flows and the signed APK's assets with a local MessagePort peer."""
import base64
import hashlib
import json
import mimetypes
import os
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright, expect
import test_studio as t

APK = t.ROOT / 'AI-Studio-Reader-20.4.apk'
ORIGIN = 'https://appassets.androidplatform.net'
TICKET = '/incoming/87654321-1234-1234-1234-123456789abc'
check = t.check

def home(b):
    for w,h in [(320,660),(360,740),(390,844),(428,900),(768,960),(1280,830)]:
        p=t.start(b,w,h)
        q=p.locator
        expect(q('#startCards img').first).to_be_visible()
        assert p.evaluate("Array.from(document.querySelectorAll('.art img')).every(i=>i.naturalWidth>0)")
        assert p.evaluate('document.body.scrollWidth<=innerWidth')
        if w<=940:
            assert p.evaluate(r"""()=>$('mobileNav').getBoundingClientRect().bottom===innerHeight &&
             $('sendBtn').getBoundingClientRect().bottom<$('mobileNav').getBoundingClientRect().top""")
        q('#hubBtn').click()
        expect(q('#hub')).to_be_visible()
        q('#hub [data-install]').click()
        assert p.evaluate("$('transfer').scrollWidth <= $('transfer').clientWidth")
        with p.expect_download() as result:
            q('.install-link').click()
        assert result.value.path().read_bytes()==APK.read_bytes()
        q('#transfer [data-close]').click()
        q('#imageViewBtn').click()
        q('#screenViewBtn').click()
        assert p.evaluate("workspace==='screen'&&!imageMode()")
        expect(q('#readerTabs')).to_be_hidden()
        expect(q('#manualScreen')).to_be_visible()
        q('#readerDownload').click()
        expect(q('#transfer')).to_be_visible()
        q('#transfer [data-close]').click()
        q('[data-screen-tip=shoot]').click()
        expect(q('#screenQuestion')).to_have_value('请从构图、光线、色彩和主体表现四方面点评照片，给出下次拍摄和后期调整的具体建议。')
        p.context.close()
    check(True,'6 种屏宽的布局、我的、下载包逐字节核对、图片切识屏')
    p=t.start(b)
    q=p.locator
    q('#prompt').fill('我的草稿')
    p.set_viewport_size({'width':360,'height':480})
    expect(q('#mobileNav')).to_be_hidden()
    p.set_viewport_size({'width':360,'height':800})
    expect(q('#mobileNav')).to_be_visible()
    q('#openSnips').click()
    q('#keepSnippet').click()
    expect(q('#savedSnips')).to_have_attribute('aria-pressed','true')
    q('#snips [data-close]').click()
    p.reload()
    q('#hubBtn').click()
    q('#mySnips').click()
    q('#savedSnips').click()
    q('#snippetList button').first.click()
    expect(q('#prompt')).to_have_value('我的草稿')
    check(not t.traffic, '键盘高度适配、提示词保存与重用均无外发')
    p.evaluate(r"""()=>{
       $('apiKey').value='local-only-123456';$('videoApiKey').value='film-only-9999';
       providerConfig.profiles.momo.apiKey='other-device-key';
       addMessage('user','整理上课的笔记');
       addMessage('assistant','## 第一章\n\n'+ ('回复内容。'.repeat(12)+'\n\n').repeat(60)+'local-only-123456');
       saveHistory();
    }""")
    q('#prompt').fill('other-device-key')
    q('#openSnips').click()
    q('#keepSnippet').click()
    expect(q('#snippetNote')).to_contain_text('敏感')
    q('#snips [data-close]').click()
    p.evaluate("window.scrollTo(0,800)")
    p.wait_for_timeout(150)
    y=p.evaluate("$('messages').getBoundingClientRect().top")
    q('#focusRead').click()
    expect(q('#composeDock')).to_be_hidden()
    expect(q('#mobileNav')).to_be_hidden()
    assert abs(p.evaluate("$('messages').getBoundingClientRect().top")-y)<2
    p.keyboard.press('Escape')
    expect(q('#composeDock')).to_be_visible()
    expect(q('#mobileNav')).to_be_visible()
    check(abs(p.evaluate("$('messages').getBoundingClientRect().top")-y)<2, '专注阅读进入、退出保持在原段落')
    y=p.evaluate('scrollY')
    q('#videoViewBtn').click()
    q('#chatViewBtn').click()
    check(abs(p.evaluate('scrollY')-y)<2,'离开视频页返回阅读位置')
    q('#hubBtn').click()
    q('#transferHelp').click()
    with p.expect_download() as result:
        q('#transferOut').click()
    data=result.value.path().read_bytes()
    check(not any(x in data for x in [b'local-only-123456',b'film-only-9999',b'other-device-key']) and
          json.loads(data)['snippets']==['我的草稿'], '备份过滤当前、备用与视频 Key，保留普通提示词')
    p.context.close()
    return data

def floating_reader(p):
    q=p.locator
    q('#screenViewBtn').click()
    expect(q('#readerTab')).to_have_attribute('aria-pressed','true')
    expect(q('#manualScreen')).to_be_hidden()
    expect(q('#readerDownload')).to_be_hidden()
    expect(q('#readerHD')).to_have_attribute('aria-pressed','true')
    expect(q('#readerDisclosure')).to_contain_text('可被系统截屏')
    for w in (320,360,393,428,760):
        p.set_viewport_size({'width':w,'height':795})
        assert p.evaluate("document.body.scrollWidth<=innerWidth && $('readerAction').scrollWidth <= $('readerAction').clientWidth+1")
        assert p.evaluate("['readerHD','readerLocal','readerCompact'].every(id => $(id).scrollWidth <= $(id).clientWidth+1)")
    p.set_viewport_size({'width':360,'height':780})
    assert p.evaluate("$('readerAction').getBoundingClientRect().bottom <= $('mobileNav').getBoundingClientRect().top")
    q('#readerAction').click()
    expect(q('#settingsDetails')).to_be_visible()
    q('#applySettings').click()
    check('readerStart' not in p.evaluate('outgoing'),'安卓专属入口，5 种屏宽和缺少密钥时的引导')
    p.evaluate("""()=>{
      $('apiMode').value='chat';$('manualModel').value='gpt-vision';$('apiKey').value='only-on-device';
      $('responseAPI').value='chat'; $('prompt').value='不外发草稿';
      syncStudio();$('readerAction').click();
    }""")
    check('readerStart' not in p.evaluate('outgoing'),'脚本点击不会发起屏幕授权')
    q('[data-screen-tip=translate]').click()
    q('#readerAction').click()
    expect(q('#readerAction')).to_be_disabled()
    p.wait_for_function("()=>outgoing.includes('readerStart')")
    expect(q('#readerCompact')).to_be_disabled()
    assert p.evaluate("""()=>readerMsg.kind==='chat' && readerMsg.provider==='grsai' && readerMsg.hd===true &&
        readerMsg.question.includes('翻译') && readerMsg.model==='gpt-vision' &&
        readerMsg.url==='https://grsai.dakka.com.cn/v1/chat/completions' &&
        readerMsg.key==='only-on-device' && !JSON.stringify(readerMsg).includes('不外发草稿')""")
    p.evaluate("post({op:'readerState',state:'idle',message:'已取消共享，没有读取画面。'})")
    expect(q('#readerNotice')).to_contain_text('已取消共享')
    expect(q('#readerAction')).to_be_enabled()
    check(p.evaluate("outgoing.filter(op=>op==='readerStart').length===1"),'取消授权可恢复，隔离聊天草稿与截图问题')
    q('#readerCompact').click()
    expect(q('#readerCompact')).to_have_attribute('aria-pressed','true')
    expect(q('#readerQualityHint')).to_contain_text('JPEG')
    assert p.evaluate("localStorage.getItem('studio_reader_quality')==='compact'")
    p.evaluate("""()=>{$('responseAPI').value='responses';providerConfig.profiles.grsai.node='global';}""")
    q('#readerAction').click()
    p.wait_for_function("()=>readerMsg.kind==='responses'")
    assert p.evaluate("readerMsg.url==='https://grsaiapi.com/v1/responses' && readerMsg.hd===false")
    p.evaluate("""post({op:'readerState',state:'active',provider:'Grsai 全球',model:'gpt-vision',question:'翻译',hd:false})""")
    expect(q('#readerAction')).to_have_text('结束悬浮识屏')
    expect(q('#screenInstructions')).to_be_hidden()
    expect(q('#readerSummary')).to_contain_text('Grsai 全球')
    expect(q('#readerSummary')).to_contain_text('兼容模式')
    expect(q('#readerQuality')).to_be_hidden()
    expect(q('#readerNotice')).to_contain_text('黄弧')
    expect(q('#readerHint')).to_contain_text('不会重复读屏')
    assert 'only-on-device' not in q('#screenWorkspace').inner_text()
    q('#manualTab').click()
    expect(q('#screenUploadBtn')).to_be_visible()
    expect(q('#readerQuality')).to_be_hidden()
    q('#readerTab').click()
    q('#readerAction').click()
    p.wait_for_function("()=>outgoing.includes('readerStop')")
    p.evaluate("post({op:'readerState',state:'idle',message:'结束'})")
    q('#readerHD').click()
    expect(q('#readerHD')).to_have_attribute('aria-pressed','true')
    check(p.evaluate("localStorage.getItem('studio_reader_quality')==='hd' && outgoing.filter(op=>op==='readerStart').length===2"),
          '高清默认、切换兼容、画质本机记忆、手动截图隔离、未额外读屏')
    check('不外发草稿'==q('#prompt').input_value(),'全球节点 Responses、共享状态和停止，保留原对话草稿')
    p.evaluate("""()=>{$('apiMode').value='v1beta';$('manualModel').value='gemini-vision';syncStudio();}""")
    q('#readerAction').click()
    p.wait_for_function("()=>readerMsg.kind==='gemini'")
    assert p.evaluate("readerMsg.url==='https://grsaiapi.com/v1beta/models/gemini-vision:streamGenerateContent?alt=sse'")
    p.evaluate("post({op:'readerState',state:'idle',message:''})")
    p.evaluate("""()=>{providerConfig.active='momo';$('apiMode').value='chat';$('manualModel').value='omni';
      $('baseUrl').value='http://invalid.example/v1';syncStudio()}""")
    q('#readerAction').click()
    expect(q('#readerNotice')).to_contain_text('HTTPS')
    p.evaluate("$('baseUrl').value='https://api.momoapi.icu/v1'")
    q('#readerAction').click()
    p.wait_for_function("()=>readerMsg.provider==='momo'")
    assert p.evaluate("readerMsg.url==='https://api.momoapi.icu/v1/chat/completions'")
    p.evaluate("post({op:'readerState',state:'active',provider:'Momo',model:'omni',question:'翻译'})")
    expect(q('#readerAction')).to_have_text('结束悬浮识屏')
    p.evaluate("$('apiKey').dispatchEvent(new Event('change'))")
    p.wait_for_function("()=>outgoing.filter(op=>op==='readerStop').length===2")
    p.evaluate("post({op:'readerState',state:'idle',message:''})")
    check(p.evaluate("outgoing.filter(op=>op==='readerStart').length===4"),'Gemini 和 Momo 路由、拒绝明文、切换凭证结束识屏')
    p.evaluate("$('apiKey').value=''")
    q('#readerLocal').click()
    expect(q('#visionModel')).to_be_hidden()
    expect(q('#screenInstructions')).to_be_hidden()
    expect(q('#readerDisclosure')).to_contain_text('仅在本机')
    q('#readerAction').click()
    p.wait_for_function('()=>readerMsg.localOnly===true')
    assert p.evaluate('readerMsg')=={'op':'readerStart','localOnly':True}
    expect(q('#readerHD')).to_be_disabled()
    p.evaluate("post({op:'readerState',state:'active',localOnly:true})")
    expect(q('#readerSummary')).to_contain_text('不上传')
    q('#manualTab').click()
    expect(q('#screenInstructions')).to_be_visible()
    q('#readerTab').click()
    q('#readerAction').click()
    p.wait_for_function("()=>outgoing.filter(op=>op==='readerStop').length===3")
    p.evaluate("post({op:'readerState',state:'idle',message:''})")
    q('#readerHD').click()
    expect(q('#visionModel')).to_be_visible()
    expect(q('#readerQualityHint')).to_contain_text('查看原文')
    check(True,'本机识字不要求 Key，不向原生端传递密钥、网址、提问、模型或草稿')
    p.evaluate("""()=>{$('prompt').value='';$('apiKey').value='';providerConfig.active='grsai';
       providerConfig.profiles.grsai.node='china';$('manualModel').value='';goTo('chat')}""")

def android(b,data):
    bundle=ZipFile(APK)
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname!='appassets.androidplatform.net':
            t.errors.append(r.request.url)
            return r.abort()
        if u.path==TICKET:
            return r.fulfill(content_type='application/octet-stream',body=t.PHOTO)
        try:
            body=bundle.read('assets'+u.path)
        except KeyError:
            return r.fulfill(status=404)
        return r.fulfill(content_type=mimetypes.guess_type(u.path)[0] or 'application/octet-stream',body=body,
                         headers={'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src https: data: blob:; img-src 'self' https: blob: data:; media-src https: blob: data:; manifest-src 'self'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"})
    c=b.new_context(viewport={'width':360,'height':780},is_mobile=True,has_touch=True)
    c.route('**/*',route)
    p=c.new_page()
    p.on('pageerror',lambda e:t.errors.append(e.stack))
    p.on('dialog',lambda d:d.accept())
    p.set_default_timeout(5100)
    p.goto(ORIGIN+'/index.html')
    q=p.locator
    p.evaluate(r"""()=>{
      const pair=new MessageChannel();
      window.peer=pair.port1;window.outgoing=[];window.pieces=[];
      window.post=m=>peer.postMessage(JSON.stringify(m));
      peer.onmessage=e=>{
        const m=JSON.parse(e.data);outgoing.push(m.op);
        if(m.op==='readerStart')window.readerMsg=m;
        if(m.op==='save'){window.total=m.size;post({op:'next',id:m.id});}
        if(m.op==='chunk'){
           pieces.push(m.content);total-=atob(m.content).length;
           post({op:total?'next':'saved',message:'OK',id:m.id});
        }
      };
      window.dispatchEvent(new MessageEvent('message',{data:'studio-port',ports:[pair.port2]}));
    }""")
    p.wait_for_function("()=>outgoing.includes('ready')")
    q('#hubBtn').click()
    expect(q('#hub [data-install]')).to_be_hidden()
    expect(q('#hubVersion')).to_contain_text('安卓识屏')
    p.evaluate("studioBack()")
    expect(q('#hub')).to_be_hidden()
    q('#migrateStart').click()
    with p.expect_file_chooser() as picker:
        q('#transferIn').click()
    picker.value.set_files(dict(name='web.json',mimeType='application/json',buffer=data))
    expect(q('#status')).to_contain_text('合并成功')
    q('#applySettings').click()
    check(p.evaluate("sessions.some(x=>x.messages?.length===2)&&exportSnippets()[0]==='我的草稿'&&!$('apiKey').value"),
          '网页版备份导入安装包内工作台，恢复记录和提示词，密钥保持为空')
    floating_reader(p)
    p.evaluate("""post({op:'share',text:'相册分享测试',files:[]})""")
    expect(q('#incoming')).to_be_visible()
    q('[data-receive=chat]').click()
    expect(q('#prompt')).to_have_value('相册分享测试')
    p.wait_for_function("()=>outgoing.includes('release')")
    check('release' in p.evaluate('outgoing'),'系统文字分享进入草稿并释放临时引用')
    files=[dict(name='照片.png',type='image/png',path=TICKET,size=len(t.PHOTO))]
    # The chat and image workspaces reuse a thumbnail element. As in StudioActivity, wait for the
    # previous temporary file to be released before delivering the next Android share.
    for index,(view,selector) in enumerate([('chat','.attach-thumb img'),('image','.attach-thumb img'),('video','#videoImagePreview img'),('screen','#screenImagePreview')], start=2):
        p.evaluate("files=>post({op:'share',text:'',files})",files)
        expect(q('#incoming')).to_be_visible()
        q(f'[data-receive={view}]').click()
        p.wait_for_function("n=>outgoing.filter(x=>x==='release').length===n",arg=index)
        expect(q(selector).first).to_be_visible()
        assert p.evaluate("workspace") == (view if view in ('screen','video') else 'chat')
        if view in ('chat','image'): assert p.evaluate("imageMode()") == (view=='image')
    check(not t.traffic and not t.errors,'模拟安卓分享图片到四个入口，缩略图正常且不自动提交')
    p.evaluate("studioBack()")
    p.evaluate("post({op:'open',message:'video'})")
    expect(q('#videoWorkspace')).to_be_visible()
    p.evaluate("studioBack()")
    expect(q('#chatWorkspace')).to_be_visible()
    p.evaluate("files=>post({op:'share',text:'',files})",files)
    expect(q('#incoming')).to_be_visible()
    p.evaluate("studioBack()")
    p.wait_for_function("()=>outgoing.filter(x=>x==='release').length===6")
    check(True,'快捷方式、系统返回、取消分享')
    p.evaluate("downloadTextFile('备份测试.txt','测试'.repeat(70000),'text/plain')")
    p.wait_for_function('()=>pieces.length>1 && total===0')
    out=b''.join(base64.b64decode(part) for part in p.evaluate('pieces'))
    check(out==('测试'*70000).encode(),'应用保存协议分块传输逐字节核对')
    c.close()
    bundle.close()

if __name__=='__main__':
    assert hashlib.sha256(APK.read_bytes()).hexdigest()==(t.ROOT/(APK.name+'.sha256')).read_text().split()[0]
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(t.Quiet,directory=str(t.ROOT)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    t.site=f'http://127.0.0.1:{server.server_port}/'
    t.traffic,t.jobs,t.errors=[],{},[]
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
        try:
            data=home(b)
            android(b,data)
            check(not t.errors,'没有页面异常或访问外部服务')
        finally:
            if t.errors:print(t.errors)
            b.close()
            server.shutdown()

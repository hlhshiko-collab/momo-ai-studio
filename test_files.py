"""Office and table regression tests. Uses only temporary documents and a mock API."""
import io
from datetime import date
import json
import os
import tempfile
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

import docx
import openpyxl
from pptx import Presentation
from playwright.sync_api import sync_playwright, expect
import test_studio as studio

check = studio.check
TABLE = """## 专业对比

可以重点了解以下专业：
| 专业 | 推荐程度（个人建议） | 主要就业方向 |
|---|:---:|---|
| **大数据与会计** | ⭐⭐⭐⭐⭐ | 企业会计、出纳、财务核算 |
| 财税大数据应用 | ⭐⭐⭐⭐ | 税务服务、代理记账、财税咨询 |
| 软件技术 | ⭐⭐⭐⭐ | 软件开发、软件测试、技术支持 |

### 容易混淆的学校

对比项目 | 郑州财税金融职业学院 | 河南财政金融学院
---|---|---
办学性质 | 公办 | 公办
办学层次 | 专科 | 本科
其他 | A\\|B | <br>第二行
备注 | =1+1 | """
TABLE += chr(96) + 'x|y' + chr(96) + '\n\n普通文字 A | B\n\n~~~text\n|a|b|\n|---|---|\n~~~'


def documents(directory):
    doc = docx.Document()
    doc.add_heading('课程安排', 1)
    doc.add_paragraph('春季拍摄练习')
    row = doc.add_table(rows=1, cols=2).rows[0]
    row.cells[0].text = '拍摄日期'
    row.cells[1].text = '四月一日'
    doc.save(directory/'拍摄安排.docx')
    book = openpyxl.Workbook()
    book.active.title = '总计划'
    book.active['A1'] = '不发这张表'
    sheet = book.create_sheet('明细')
    sheet.append(['数量', '单价', '小计'])
    sheet.append([4, 12, '=A2*B2'])
    sheet.append([None, '备注', '仅本轮可见'])
    sheet.row_dimensions[4].hidden = True
    sheet['A4'] = '隐藏数据'
    sheet['A5'] = date(2026, 12, 27)
    sheet['B5'] = 0.35
    sheet['B5'].number_format = '0.00%'
    sheet.column_dimensions['D'].hidden = True
    sheet['D3'] = '隐藏列数据'
    book.create_sheet('不展示').sheet_state = 'hidden'
    book.save(directory/'费用.XLSX')
    prs = Presentation()
    for title in ['第一节 光圈与快门', '第二节 构图与运镜', '隐藏页']:
        slide = prs.slides.add_slide(prs.slide_layouts[0])
        slide.shapes.title.text = title
    slide._element.set('show', '0')
    prs.save(directory/'课件.pptx')


def view(p, name):
    if os.getenv('PREVIEW'):
        p.wait_for_timeout(280)
        p.screenshot(path=os.environ['PREVIEW']+name+'.png')


def exported(p, kind):
    q = p.locator
    q('[data-action=export-files]').last.click()
    q('#exportType').select_option(kind)
    q('#exportName').fill('专业比较')
    if kind == 'docx':
        view(p, 'download')
    with p.expect_download() as d:
        q('#exportDownload').click()
    assert d.value.suggested_filename == '专业比较.'+kind
    if os.getenv('PREVIEW'):
        Path(os.environ['PREVIEW']+'sample.'+kind).write_bytes(d.value.path().read_bytes())
    return io.BytesIO(d.value.path().read_bytes())


def tables(p):
    q = p.locator
    p.evaluate("""text=>{
      addMessage('user','请比较几个专业');
      addMessage('assistant',text);
    }""", TABLE)
    grids = q('.md-grid')
    expect(grids).to_have_count(2)
    first, second = grids.first, grids.last
    check(first.locator('tbody tr').count() == 3 and first.locator('th').count() == 3 and
          second.locator('tbody tr').count() == 4 and q('.md-block code').count() == 1,
          '识别两类表格，保留普通竖线与围栏内原文')
    check(second.locator('tbody tr').nth(2).locator('td').nth(1).inner_text() == 'A|B'
          and second.locator('code').inner_text() == 'x|y', '转义竖线和行内代码')
    first.locator('[data-action=copy-grid]').click()
    expect(first.locator('[data-action=copy-grid]')).to_have_text('已复制')
    check('大数据与会计\t⭐⭐⭐⭐⭐\t企业会计' in p.evaluate('navigator.clipboard.readText()'), '复制表格为制表符分列数据')
    first.evaluate("el=>el.scrollIntoView({block:'start'})")
    view(p, 'table')
    first.locator('[data-action=flip-grid]').click()
    view(p, 'cards')
    check(first.locator('td').first.get_attribute('data-heading') == '专业' and q('.md-grid.cards').count() == 1
          and p.evaluate('document.documentElement.scrollWidth===innerWidth'), '卡片单独切换，页面未溢出')
    with p.expect_download() as d:
        first.locator('[data-action=save-grid]').click()
    single = openpyxl.load_workbook(io.BytesIO(d.value.path().read_bytes()))
    check(single.active['B2'].value == '⭐⭐⭐⭐⭐' and len(single.sheetnames) == 1, '保存单张表格后可重新读取')
    q('[data-action=copy-message]').last.click()
    expect(q('[data-action=copy-message]').last).to_have_text('已复制')
    check(p.evaluate('navigator.clipboard.readText()') == TABLE, '复制整条保留 Markdown 源文')
    word = docx.Document(exported(p, 'docx'))
    check(word.paragraphs[0].text == '专业对比' and len(word.tables) == 2 and
          word.tables[1].cell(2, 2).text == '本科' and '复制表格' not in str(word._element.xml),
          '下载并重开 Word，标题、可编辑表格及正文正确')
    deck = Presentation(exported(p, 'pptx'))
    text = ' '.join(shape.text for slide in deck.slides for shape in slide.shapes if shape.has_text_frame)
    check(len(deck.slides) >= 2 and '财税大数据应用' in text and '容易混淆的学校' in text
          and '存为 Excel' not in text, '重开 PowerPoint 提纲，各节标题及表格内容均可编辑')
    multi = openpyxl.load_workbook(exported(p, 'xlsx'))
    cell = multi.worksheets[1]['B5']
    check(len(multi.sheetnames) == 2 and cell.value == '=1+1' and cell.data_type == 's', '多工作表 Excel 重开，单元格不执行公式')
    check(exported(p, 'md').read().decode() == TABLE and
          '专业\t推荐程度' in exported(p, 'txt').read().decode(), '原文和纯文本下载')
    p.reload()
    expect(q('.md-grid')).to_have_count(2)
    check(q('.msg.assistant .msg-body').get_attribute('data-raw-content') == TABLE, '历史重载后原文保留并显示表格')
    p.evaluate("""()=>{
      const body=addMessage('assistant','');
      streamMarkdown(body,'A|B|C|D\\n---|---|---|---\\n1|2|3|4\\n');
    }""")
    grid = q('.md-grid').last
    expect(grid.locator('th')).to_have_count(4)
    grid.locator('button').first.click()
    p.evaluate("""()=>finishMarkdown(document.querySelector('.msg:last-child .msg-body'),
      'A|B|C|D\\n---|---|---|---\\n1|2|3|4\\n5|6|7|8\\n\\n结束')""")
    check(grid.locator('tbody tr').count() == 2 and 'cards' in grid.get_attribute('class'), '流式追加保留已切换的阅读模式')
    check(p.evaluate("""()=>{
      const body=document.createElement('section');
      const head='大表\\n项目|数量|分类|说明\\n---|---|---|---\\n';
      const base=head+Array.from({length:350},(_,i)=>i+'|3|分类|说明').join('\\n');
      const state={offset:0,first:null,raw:base,timer:0};
      paintStream(body,state);
      const row=body.querySelector('tbody tr');
      state.raw+='\\n最后|5|';
      paintStream(body,state);
      state.raw+='完成|其余\\n\\n最后段落';
      paintStream(body,state);
      return row===body.querySelector('tbody tr')&&body.querySelectorAll('tbody tr').length===351&&
        body.querySelector('tbody tr:last-child td:last-child').textContent==='其余'&&
        body.lastElementChild.textContent==='最后段落';
    }"""), '351 行表格分块到达时复用原行，正确收尾')
    check(p.evaluate("""async()=>{
      const blocks=[{level:1,text:'活动计划'},{text:'先定机位。'.repeat(490)+'结束标记'},
        {level:2,text:'预备方案'},{rows:[['类别','内容'],['备机','准备电池']]}];
      for(const [kind,blob] of [['pptx',Office.slides(blocks,'测试')],
        ['docx',Office.word(blocks)],['xlsx',Office.excel([blocks[3].rows])]]){
        const sections=await Office.read(blob,kind);
        const all=sections.map(x=>x.text).join('\\n');
        if(!all.includes('准备电池') || (kind!=='xlsx'&&!all.includes('结束标记')))return false;
        if(kind==='pptx'&&sections.length<7)return false;
      }
      return true;
    }"""), '新导出的三种文档均可再次读入，长文字提纲自动分页')


def uploads(p, directory):
    q = p.locator
    studio.configure(p)
    pick = q('#documentFiles')
    before = len(studio.traffic)
    with p.expect_file_chooser() as chooser:
        q('#fileBtn').click()
    chooser.value.set_files([directory/'拍摄安排.docx', directory/'费用.XLSX', directory/'课件.pptx'])
    expect(q('.file-open')).to_have_count(3)
    view(p, 'draft')
    q('.file-open').nth(0).click()
    expect(q('#previewText')).to_contain_text('拍摄日期')
    q('#confirmFileScope').click()
    for i, label in [(1, '明细'), (2, '第 2 页')]:
        q('.file-open').nth(i).click()
        expect(q('#fileScope option')).to_have_count(3)
        assert label in q('#fileScope option').last.inner_text()
        q('#fileScope').select_option('1')
        if i == 1:
            view(p, 'sheet')
        q('#confirmFileScope').click()
    check(before == len(studio.traffic), '预览真实 DOCX、XLSX、PPTX、选表和选页时无外发请求')
    studio.send(p, '整理资料')
    text = studio.last('/chat/completions')[1]['messages'][-1]['content']
    check(all(s in text for s in ['春季拍摄练习', '拍摄日期\t四月一日', '4\t12\t=A2*B2', '2026-12-27\t35%', '第二节 构图与运镜'])
          and all(s not in text for s in ['不发这张表', '隐藏数据', '隐藏列数据', '光圈与快门', '隐藏页','base64,']),
          '只发送所选内容和正文，日期和百分比转换，跳过隐藏行列、隐藏工作表和隐藏页')
    check('仅本轮可见' not in p.evaluate('JSON.stringify(localStorage)') and '拍摄安排.docx' in q('.msg.user').last.inner_text(),
          '聊天仅存附件名，不把源文件内容放入历史')
    expect(q('.file-chip')).to_have_count(0)
    pick.set_input_files([dict(name='损坏.docx', mimeType='application/octet-stream', buffer=b'broken'),
                          dict(name='有效.txt', mimeType='text/plain', buffer=b'valid')])
    expect(q('#fileWarning')).to_be_visible()
    count = len(studio.traffic)
    q('#sendBtn').click()
    check(len(studio.traffic) == count and q('#sendWarning').is_visible(), '有文件未加入时阻止无提示发送')
    q('#ignoreFile').click()
    q('[aria-label=移除文件]').click()
    pick.set_input_files(dict(name='long.txt', mimeType='text/plain', buffer=('甲'*120500).encode()))
    expect(q('#filePreview')).to_be_visible()
    expect(q('#fileScope option')).to_have_count(3)
    q('#fileScope').select_option('2')
    q('#confirmFileScope').click()
    studio.send(p, '')
    text = studio.last('/chat/completions')[1]['messages'][-1]['content']
    check(text.count('甲') == 500 and '第 3 段' in text, '超长文件由用户选段，空提示词使用文档摘要')
    pick.set_input_files([dict(name=f'课件{i}.txt', mimeType='text/plain', buffer=b'part') for i in range(9)])
    expect(q('#fileWarning')).to_contain_text('8 个')
    check(q('.file-chip').count() == 8, '第九个附件提示数量限制')
    p.reload()
    expect(q('.file-chip')).to_have_count(0)
    limits = p.evaluate("""async()=>{
      const tests=[[{name:'照片.pptx',size:33},[]],[{name:'书.docx',size:32},[33]],[{name:'资料.pdf',size:25},[]],[{name:'原文.txt',size:5,type:'text/plain'},[]]];
      return Promise.all(tests.map(async ([f,other])=>{
        f.size*=1048576;
        try{await readAttachment(f,other.map(n=>({size:n*1048576})));return ''}
        catch(e){return e.message}
      }))
    }""")
    check(all(value in msg for value, msg in zip(['32 MB', '64 MB', '24 MB', '4 MB'], limits)), '单文件、合计、原件与纯文字分别限额')


def direct(p, directory):
    q = p.locator
    studio.configure(p)
    calls = []
    downloads = []
    annotation = {'type':'container_file_citation','container_id':'cntr_mock','file_id':'cfile_mock','filename':'结果.docx'}
    headers = {'access-control-allow-origin':'*'}
    def answer(route):
        req = route.request
        calls.append(req.post_data_json)
        if len(calls) == 1:
            output = {'output':[{'content':[{'type':'output_text','text':'已生成', 'annotations':[annotation]}]}]}
            data = [{'type':'response.output_text.delta', 'delta':'已生成'},
                    {'type':'response.output_text.annotation.added','annotation':annotation},
                    {'type':'response.completed','response':output}]
            route.fulfill(content_type='text/event-stream', headers=headers,
                          body='\n\n'.join('data: '+json.dumps(x) for x in data))
        else:
            refs = [dict(annotation,file_id='../bad'),dict(annotation,filename='unsafe.html')]
            if len(calls) == 3:
                refs.append(annotation)
            route.fulfill(headers=headers,json={'output':[{'type':'message','content':[{
                'type':'output_text','text':'仅文字','annotations':refs}]}]})
    def getfile(route):
        downloads.append(route.request.url)
        route.fulfill(content_type='application/octet-stream', headers=headers, body=(directory/'拍摄安排.docx').read_bytes())
    p.route('**/v1/responses',answer)
    p.route('**/v1/containers/**',getfile)
    pick = q('#documentFiles')
    pick.set_input_files(dict(name='课件.ppt',mimeType='application/vnd.ms-powerpoint',buffer=b'old-office'))
    expect(q('#fileSummary')).to_contain_text('另存为')
    q('#sendBtn').click()
    check(q('#sendWarning').is_visible() and not calls,'旧版 Office 未经选择不会直接发送到普通聊天')
    q('#chatContext').click()
    q('#modelSelect').select_option('gpt-6.3-astra')
    q('#responseAPI').select_option('responses')
    expect(q('#directFiles')).not_to_be_checked()
    q('#directFiles').check()
    q('#applySettings').click()
    expect(q('#fileModeHint')).to_be_visible()
    pick.set_input_files(dict(name='资料.pdf',mimeType='application/pdf',buffer=b'%PDF-1.7'))
    expect(q('.file-chip')).to_have_count(2)
    studio.send(p,'制作一个文档')
    data = calls[0]
    parts = data['input'][-1]['content']
    check([part['type'] for part in parts] == ['input_text', 'input_file', 'input_file'] and
          parts[-1]['file_data'].startswith('data:application/pdf;base64,') and
          'undefined' not in parts[0]['text'] and data['tools'][0]['type'] == 'code_interpreter',
          'Responses 旧版 Office 与 PDF 原件、单次代码解释器参数')
    expect(q('.returned-files button')).to_have_count(1)
    check(not downloads and not q('#directFiles').is_checked() and q('#fileModeHint').is_hidden(),
          'SSE 结构化文件去重，不自动下载，单次开关复位')
    with p.expect_download() as d:
        q('.returned-files button').click()
    check('春季拍摄练习' in docx.Document(d.value.path()).paragraphs[1].text and
          downloads == ['https://grsaiapi.com/v1/containers/cntr_mock/files/cfile_mock/content'], '下载取自原节点，文件可打开')
    q('#chatContext').click()
    q('#directFiles').check()
    q('#applySettings').click()
    studio.send(p,'尝试')
    expect(q('.msg.assistant').last.locator('.returned-files')).to_contain_text('未收到')
    check(q('.returned-files button').count() == 1,'无有效结构化文件标记时显示回退提示，不信任任意地址或扩展名')
    studio.send(p,'再问')
    check('tools' not in calls[-1] and q('.returned-files button').count() == 2 and
          'cntr_mock' not in p.evaluate('JSON.stringify(localStorage)'), '普通请求不带工具，JSON 附件不持久化')
    q('#connectionBtn').click()
    q('#grsaiNode').select_option('china')
    q('#applySettings').click()
    q('.returned-files button').last.click()
    expect(q('.returned-files .error')).to_contain_text('节点')
    check(len(downloads) == 1, '切换节点后不会用其他节点下载原文件')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as root, sync_playwright() as pw:
        directory = Path(root)
        documents(directory)
        server = ThreadingHTTPServer(('127.0.0.1',0),partial(studio.Quiet,directory=str(studio.ROOT)))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        studio.site = f'http://127.0.0.1:{server.server_port}/'
        studio.traffic, studio.jobs, studio.errors = [], {}, []
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox'])
        try:
            for test in [tables, uploads, direct]:
                p = studio.start(browser)
                test(p) if test is tables else test(p, directory)
                p.context.close()
            check(not studio.errors, '无页面异常')
        finally:
            if studio.errors:
                print(studio.errors)
            browser.close()
            server.shutdown()

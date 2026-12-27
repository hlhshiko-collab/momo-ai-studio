"""Render the original illustrations offline after editing scenes.js. No API calls."""
import base64
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
scenes = ('dawn','orbit','sea')
if __name__=='__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=['--no-sandbox'])
        try:
            page = browser.new_page()
            page.set_content(''.join(f'<div data-scene="{scene}"></div>' for scene in scenes))
            page.add_script_tag(path=str(root/'scenes.js'))
            for scene in scenes:
                data = page.locator(f'[data-scene={scene}] canvas').evaluate("c=>c.toDataURL('image/webp',.88)")
                assert data.startswith('data:image/webp;base64,')
                (root/f'{scene}.webp').write_bytes(base64.b64decode(data.split(',',1)[1]))
        finally:
            browser.close()

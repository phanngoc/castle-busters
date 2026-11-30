"""E2E Đấu Online: hai trình duyệt (hai profile = hai người chơi khác nhau) cùng bấm
ĐẤU ONLINE → được ghép vào một phòng → đếm ngược → đánh nhau → kiểm tra hai bên
thấy CÙNG một trận (lâu đài của tôi ở bên kia là lâu đài địch) → một người thoát
→ người còn lại thắng do đối thủ bỏ trận.

Chạy:  python3 test/online_e2e.py http://127.0.0.1:8098/g/castle/
Ảnh chụp lưu ở /tmp/castle-e2e-*.png
"""
import sys, time
from playwright.sync_api import sync_playwright

URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8098/g/castle/').rstrip('/') + '/?debug=1'
PHONE = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)


def state(p):
    return p.evaluate("""() => { const S = window.__cb && window.__cb.S; if (!S) return null;
      const n = c => c.cols.reduce((a, k) => a + k.bricks.length, 0);
      return { online: !!S.online, running: S.running, over: S.over, time: S.time, energy: S.energy,
        me: n(S.left), opp: n(S.right), units: S.units.map(u => u.side + u.type), result: S.result,
        hud: [document.getElementById('nameP').textContent, document.getElementById('nameE').textContent] } }""")


def wait(p, js, timeout=15, what=''):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if p.evaluate(js):
            return
        time.sleep(0.2)
    raise AssertionError('hết giờ chờ: ' + (what or js))


def fire(p, fx=0.8, fy=0.6):
    w, h = 390, 844
    p.mouse.move(w * fx, h * fy); p.mouse.down(); p.mouse.move(w * fx + 4, h * fy + 4); p.mouse.up()


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome', headless=True, args=['--no-sandbox'])
    ca, cb = br.new_context(**PHONE), br.new_context(**PHONE)
    a, b = ca.new_page(), cb.new_page()
    errs = []
    for name, pg in (('A', a), ('B', b)):
        pg.on('pageerror', lambda e, n=name: errs.append(f'{n}: {e}'))
        pg.goto(URL)
        pg.wait_for_function('window.ArcadeGame && window.ArcadeGame.rooms', timeout=15000)
    a.fill('#nameIn', 'An'); b.fill('#nameIn', 'Bình')

    a.click('#onlineBtn')
    wait(a, "document.getElementById('inviteCode').textContent.length === 4", what='A vào phòng chờ')
    code = a.text_content('#inviteCode')
    a.screenshot(path='/tmp/castle-e2e-1-searching.png')
    b.click('#onlineBtn')
    wait(b, "document.getElementById('inviteCode').textContent.length === 4", what='B được ghép')
    assert b.text_content('#inviteCode') == code, 'B phải vào ĐÚNG phòng A đang chờ'
    print('✓ ghép trận: cùng phòng', code)

    wait(a, "window.__cb.S && window.__cb.S.online", what='A vào trận')
    time.sleep(0.6)
    a.screenshot(path='/tmp/castle-e2e-2-countdown.png')
    wait(a, "window.__cb.S.running", 6, 'hết đếm ngược')
    wait(b, "window.__cb.S && window.__cb.S.running", 6, 'B hết đếm ngược')
    sa, sb = state(a), state(b)
    assert sa['hud'] == ['An', 'Bình'] and sb['hud'] == ['Bình', 'An'], (sa['hud'], sb['hud'])
    print('✓ đếm ngược xong, HUD đúng tên mỗi bên', sa['hud'], sb['hud'])

    # A ra lính + bắn; B ra lính
    a.click('.card >> nth=0'); b.click('.card >> nth=1')
    time.sleep(0.4)
    fire(a)
    time.sleep(0.5)
    sa, sb = state(a), state(b)
    assert 'Lrusher' in sa['units'] and 'Rknight' in sa['units'], sa['units']
    assert 'Rrusher' in sb['units'] and 'Lknight' in sb['units'], 'B thấy lính A là địch (bên phải): ' + str(sb['units'])
    print('✓ lính mỗi bên hiện đúng phía trên cả hai máy', sa['units'], sb['units'])

    for i in range(6):
        time.sleep(1.0)
        fire(a, 0.78 + (i % 3) * 0.04, 0.62)
        fire(b, 0.82, 0.6)
        if i == 2:
            a.click('.card >> nth=2'); b.click('.card >> nth=0')
    time.sleep(1.5)
    a.screenshot(path='/tmp/castle-e2e-3-battle-A.png')
    b.screenshot(path='/tmp/castle-e2e-3-battle-B.png')
    sa, sb = state(a), state(b)
    print('  A thấy: tôi', sa['me'], 'địch', sa['opp'], '| B thấy: tôi', sb['me'], 'địch', sb['opp'], '| t=%.1f' % sa['time'])
    assert sa['opp'] < 28, 'đại bác của A phải phá được gạch'
    # cùng một trận: lâu đài của A (A thấy) == lâu đài địch (B thấy), lệch tối đa 1 tick
    assert abs(sa['me'] - sb['opp']) <= 1 and abs(sa['opp'] - sb['me']) <= 1, (sa, sb)
    assert abs(sa['time'] - sb['time']) < 0.5
    print('✓ hai máy thấy cùng một trận')

    # hết trận 1 (KO hoặc hết giờ/hiệp phụ) → cả hai thấy kết quả NGƯỢC nhau
    for i in range(90):
        if state(a)['over'] and state(b)['over']:
            break
        fire(a); fire(b); time.sleep(1.0)
    wait(a, "document.getElementById('endOv').classList.contains('show')", 5, 'A thấy bảng kết quả')
    wait(b, "document.getElementById('endOv').classList.contains('show')", 5, 'B thấy bảng kết quả')
    ra, rb = state(a)['result'], state(b)['result']
    assert (ra, rb) in (('win', 'lose'), ('lose', 'win'), ('draw', 'draw')), (ra, rb)
    a.screenshot(path='/tmp/castle-e2e-4-end-A.png')
    print('✓ trận 1 kết thúc: A', ra, '/ B', rb, '—', a.text_content('#endScore'))

    # đấu lại: A bấm trước → B thấy lời mời; B bấm → trận mới
    a.click('#againBtn')
    wait(b, "document.getElementById('endLevel').textContent.indexOf('muốn đấu lại') >= 0", 5, 'B thấy lời mời đấu lại')
    b.click('#againBtn')
    wait(a, "window.__cb.S.running && !window.__cb.S.over", 8, 'trận 2 bắt đầu')
    sa = state(a)
    assert sa['me'] == 28 and sa['opp'] == 28 and not sa['units'], sa
    print('✓ đấu lại: trận mới, lâu đài nguyên vẹn')

    # B thoát hẳn giữa trận 2 → A thắng do đối thủ bỏ trận
    cb.close()
    wait(a, "window.__cb.S && window.__cb.S.over", 60, 'A thắng do B bỏ trận')
    time.sleep(1.2)
    sa = state(a)
    a.screenshot(path='/tmp/castle-e2e-5-forfeit-A.png')
    assert sa['result'] == 'win', sa
    assert 'bỏ trận' in a.text_content('#endScore')
    print('✓ đối thủ bỏ trận → A thắng:', a.text_content('#endScore'))

    assert not errs, errs
    print('✓ không có lỗi JS')
    br.close()

# webexplorer (wx)

เครื่องมือทดสอบเว็บแอปที่ **เรียนรู้เอง**: ล็อกอินผ่าน Auth0 แล้วเดินจากหน้าแรก กดทุกปุ่มทุกลิงก์
จำว่าแต่ละหน้ามีปุ่มอะไร และกดแล้วไปที่ไหน แล้วใช้ความจำนั้นทดสอบแอปซ้ำก่อนปล่อยให้ผู้ใช้จริง

```
wx login    → ล็อกอิน Auth0 เก็บ session ไว้
wx explore  → เรียนรู้: เดินทุกหน้า กดทุกปุ่ม บันทึกลง .wx/site-map.json
wx test     → ทดสอบตามที่จำไว้ ได้รายงาน HTML + JUnit (exit 1 ถ้าพัง: ใช้บล็อกการ deploy ได้)
wx map      → ดูแผนที่ทุกหน้าและทุกปุ่ม พร้อมภาพหน้าจอ
```

## ติดตั้ง

ต้องใช้ Node.js 18 ขึ้นไป

```bash
cd webexplorer
npm install
npx playwright install chromium
cp wx.config.example.json wx.config.json   # แล้วแก้ baseUrl และ auth0Hosts
```

## ตั้งค่าบัญชีทดสอบ

ใช้ **บัญชีทดสอบแยก** บน **staging** เท่านั้น อย่าใช้บัญชีจริงหรือรันบน production เพราะตัวสำรวจจะกดปุ่มจริงและส่งฟอร์มจริง

```bash
export WX_USERNAME='qa@your-company.com'
export WX_PASSWORD='...'
export WX_TOTP_SECRET='...'   # เฉพาะถ้าบัญชีเปิด MFA แบบ authenticator app (ใส่ secret base32)
```

ค่าใน `wx.config.json` ที่ต้องดู:

| ค่า | ความหมาย |
| --- | --- |
| `baseUrl` | URL ของแอป (ทับได้ด้วย env `WX_BASE_URL` เช่นสลับ staging/UAT) |
| `auth.auth0Hosts` | โดเมนล็อกอินของ Auth0 ถ้าใช้ custom domain (เช่น `login.your-app.com`) ส่วน `*.auth0.com` รู้จักเองอยู่แล้ว |
| `auth.loginButtonText` | ถ้าแอปมีหน้าแรกที่ต้องกด "Log in" ก่อนถึงจะไป Auth0 ใส่ข้อความปุ่มนั้น |
| `auth.loggedInSelector` | selector ที่มีเฉพาะตอนล็อกอินแล้ว (เช่นเมนูผู้ใช้) ช่วยให้ตรวจว่าล็อกอินจริง |
| `explore.denyPatterns` | regex ของปุ่ม/ลิงก์ที่ **ห้ามกด** ค่าเริ่มต้นมี logout, delete, remove, ลบ, ออกจากระบบ ฯลฯ |
| `explore.formData` | ค่าที่จะกรอกในฟอร์มตามชื่อช่อง (ช่องอื่นจะกรอกข้อมูลทดสอบให้เองตามชนิด) |
| `explore.maxStates` | จำนวนหน้าสูงสุดที่จะเดินต่อรอบ |
| `test.ignoreConsolePatterns` | error ใน console ที่ยอมรับได้ ไม่นับว่าพัง |

รองรับการล็อกอิน Auth0 แบบ Universal Login (ทั้งกรอกอีเมลกับรหัสในหน้าเดียว และแบบกรอกอีเมลก่อนแล้วค่อยรหัส), Classic Lock,
หน้าขอความยินยอม (consent) และ MFA แบบ TOTP ถ้า session หมดอายุระหว่างทาง จะล็อกอินใหม่ให้เอง

## มันเรียนรู้อย่างไร

1. เปิดหน้าแรก (`startPath`) ถ้าถูกเด้งไป Auth0 ก็ล็อกอินให้
2. หาทุกอย่างที่กดได้ในหน้า: ลิงก์ ปุ่ม แท็บ เมนู ถ้ามี dialog เปิดอยู่จะดูเฉพาะใน dialog
3. กดทีละปุ่ม (กลับมาหน้าเดิมก่อนกดปุ่มถัดไปทุกครั้ง) ถ้าปุ่มอยู่ในฟอร์มจะกรอกข้อมูลทดสอบให้ก่อน
4. ดูว่ากดแล้วเกิดอะไร: ไปหน้าใหม่ / เปิด dialog / เปลี่ยนแท็บ (URL เดิมแต่ปุ่มชุดใหม่) / เปิดแท็บเบราว์เซอร์ใหม่ / ออกนอกระบบ / อยู่หน้าเดิม
5. หน้าใหม่ที่เจอจะถูกเข้าคิวไปสำรวจต่อ จนไม่มีหน้าใหม่แล้ว
6. บันทึกทุกอย่างลง `.wx/site-map.json` พร้อมภาพหน้าจอของแต่ละหน้า

ฉลาดขึ้นนิดหน่อยเพื่อไม่ให้ช้า:
- URL ที่ต่างกันแค่ ID (`/orders/1001`, `/orders/1002`) ถือเป็นหน้าแบบเดียวกัน (`/orders/:id`) และลองกดลิงก์แบบเดียวกันแค่ 2 อัน (`samePatternLimit`)
- ลิงก์เมนูที่เหมือนกันทุกหน้า กดจริงแค่ครั้งแรก หน้าอื่นจำผลไว้เลย
- หน้าที่เปิดด้วย URL ตรงๆ ไม่ได้ (เช่นหน้าหลังส่งฟอร์ม หรือ dialog) จะไปถึงโดยกดตามเส้นทางเดิมที่เคยเจอ

**รันซ้ำได้เรื่อยๆ** `wx explore` รอบต่อไปจะใช้ความจำเดิม กดเฉพาะปุ่มที่เพิ่งเพิ่มเข้ามา และลบปุ่มที่หายไปแล้วออกจากความจำ
ถ้าอยากให้กดใหม่ทั้งหมดใช้ `wx explore --refresh` ถ้าอยากล้างทั้งหมดใช้ `wx forget`

## การทดสอบ (`wx test`)

มีสองแบบ รันทั้งคู่เป็นค่าเริ่มต้น:

- **Journeys — เดินตั้งแต่หน้าแรกถึงหน้าสุดท้าย**: หนึ่งเส้นทางต่อ "หน้าปลายทาง" แต่ละหน้า กดต่อกันในเบราว์เซอร์เดียวเหมือนผู้ใช้จริง
  เช่น หน้าแรก → Cart → Checkout → (กรอกฟอร์ม) Place order → Thank you
- **Edges — ทีละปุ่ม**: ทุกปุ่มที่จำไว้ยังอยู่ไหม และยังพาไปที่เดิมไหม

จะนับว่า **ไม่ผ่าน** เมื่อ:
- ปุ่มที่เคยมีหายไป หรือกดไม่ได้
- กดแล้วไปผิดหน้า หรือโดนเด้งไปหน้าล็อกอิน
- มี error ใน console, JavaScript exception, API ตอบ 5xx หรือหน้าเว็บเป็น 404/403

ผลลัพธ์อยู่ใน `.wx/runs/<เวลา>/`: `report.html` (มีภาพหน้าจอตอนพัง), `results.json`, `junit.xml`
ถ้าเจอปุ่มใหม่ที่ยังไม่เคยเรียนรู้ จะขึ้นเป็น "ควรดู" ให้รัน `wx explore` อีกรอบ

## ขั้นตอนที่แนะนำก่อนปล่อยแต่ละเวอร์ชัน

1. ครั้งแรก: `wx explore` บนเวอร์ชันที่รู้ว่าใช้งานได้ดี แล้วเปิด `wx map` ไล่ดูว่าเรียนรู้ถูก
   (ไฟล์ `.wx/site-map.json` commit เก็บไว้ได้ ใช้เป็น baseline ของทีม)
2. ทุกครั้งที่ deploy ขึ้น staging: `wx test`
   - ผ่าน → ปล่อยได้
   - ไม่ผ่าน → ดู `report.html` ถ้าเป็นบั๊กก็แก้ ถ้าเป็นการเปลี่ยนที่ตั้งใจ (ย้ายปุ่ม เปลี่ยนเมนู) ให้รัน `wx explore` อัปเดตความจำ

### ใส่ใน CI (GitHub Actions)

```yaml
- name: Pre-release test
  working-directory: webexplorer
  env:
    WX_BASE_URL: https://staging.your-app.com
    WX_USERNAME: ${{ secrets.WX_USERNAME }}
    WX_PASSWORD: ${{ secrets.WX_PASSWORD }}
  run: |
    npm ci && npx playwright install --with-deps chromium
    node bin/wx.js test
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: wx-report, path: webexplorer/.wx/runs }
```

## ทดลองกับแอปเดโม

มีร้านค้าจำลองพร้อมเซิร์ฟเวอร์ล็อกอินที่ทำงานแบบ Auth0 ใน `demo/`

```bash
npm run demo &                         # แอป :4100, ล็อกอิน :4101
cd demo
export WX_USERNAME=qa@example.com WX_PASSWORD='Passw0rd!'
node ../bin/wx.js explore              # เรียนรู้ 14 หน้า (หน้า, dialog, แท็บ, หน้าหลังส่งฟอร์ม)
node ../bin/wx.js test                 # 29/29 ผ่าน
# หยุดเซิร์ฟเวอร์แล้วเปิดใหม่แบบมีบั๊ก: DEMO_BUG=1 npm run demo
node ../bin/wx.js test                 # จับลิงก์ Orders เสีย (404) และ JS error ในหน้า Settings → exit 1
```

## ข้อจำกัด

- ไม่กดปุ่มอันตรายตาม `denyPatterns` ดังนั้นฟีเจอร์ลบ/ออกจากระบบจะไม่ถูกทดสอบ (ตั้งใจ)
- แอปที่เปลี่ยนหน้าตาแบบสุ่มหรือเรียลไทม์มากๆ อาจทำให้แยกหน้าไม่ออก ปรับ `keepQueryParams`, `maxViewsPerPage` หรือใส่ `data-testid` ให้ปุ่มสำคัญจะช่วยให้นิ่งขึ้น
- ตรวจว่า "ไปถูกหน้า" และ "ไม่มี error" แต่ไม่ได้ตรวจว่าตัวเลขหรือข้อความในหน้าถูกต้อง
- ล็อกอินแบบ social (Google/Facebook) หรือ MFA แบบ SMS/push ทำอัตโนมัติไม่ได้ ให้ใช้บัญชีทดสอบแบบ username/password

# สนุกเกอร์

เกมสนุกเกอร์ 3D ในเบราว์เซอร์ มีมุมมองด้านบนและมุมหลังลูก
ควบคุมแบบเกม 2D คลาสสิก: ครอสแฮร์เล็ง คลิกแทง ลากคิวตั้งแรง คลิกลูกขาวตั้งสปิน

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/nuttawoot-bao/snooker-online)

## รันบนเครื่องนี้

```bash
cd snooker-online
npm install
npm start
```

เปิด [http://127.0.0.1:3300](http://127.0.0.1:3300)

ค่าเริ่มต้นเซิร์ฟเวอร์ bind ที่ `127.0.0.1` เครื่องอื่นในวง LAN เข้าไม่ถึง

## ขึ้นเว็บด้วย Render

1. ขึ้นโค้ดขึ้น GitHub
2. ใน Render สร้าง Web Service จาก repo นี้ ใช้แผน Free
3. Build Command: `npm install`
4. Start Command: `npm start`
5. ตั้ง Environment `HOST=0.0.0.0`

Render จะใส่ `PORT` ให้เอง เปิดลิงก์ `https://snooker-bao.onrender.com`

ชื่อ `snooker-online.onrender.com` มีเกมอื่นใช้อยู่แล้ว จึงใช้ชื่อบริการ `snooker-bao`

แผนฟรีหลับหลังไม่มีคนเล่นประมาณ 15 นาที ครั้งแรกหลังหลับอาจรอราว 1 นาที ห้องเล่นเก็บในหน่วยความจำ ถ้าเซิร์ฟเวอร์รีสตาร์ท ห้องจะหาย

## โหมด

- เล่นกับคอมพิวเตอร์ 3 ระดับ
- ฝึกซ้อม จัดตำแหน่งลูก ย้อนช็อต รีเพลย์ช้า
- สองคนในเครื่องเดียว
- สร้างห้อง / เข้าห้อง ด้วยรหัส 4 ตัว เปิดสองแท็บแล้วเล่นด้วยกันได้

## กติกาที่ใช้

แดงสลับสี ลูกสีขึ้นจุดใหม่จนกว่าแดงหมด แล้วเก็บสีเหลืองถึงดำ ฟาวล์อย่างน้อย 4 แต้ม ลูกขาวตกหลุมวางใหม่ในเซมิเซอร์เคิล
## เครดิตเสียง

เสียงลูกลงหลุมแล้วไหลในราง (`public/sounds/ball-return.m4a`) ตัดมาจาก
"Pool Table Ball Return" จาก [Google Sound Library](https://developers.google.com/assistant/tools/sound-library/sports)
ใช้ภายใต้สัญญาอนุญาต [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ตัดช่วง 0.27–1.47 วินาที และเฟดท้าย

export const TABLE_W = 3569;
export const TABLE_H = 1778;
export const BALL_R = 26.25;
export const BAULK = 737;
export const D_RADIUS = 292;
export const BLACK_FROM_TOP = 324;

export const COLOUR_ORDER = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];

export const BALL_VALUE = {
  red: 1,
  yellow: 2,
  green: 3,
  brown: 4,
  blue: 5,
  pink: 6,
  black: 7,
  cue: 4,
};

export const BALL_FILL = {
  cue: '#f4f0e4',
  red: '#c81e32',
  yellow: '#f0c419',
  green: '#1f8a3b',
  brown: '#8b4a22',
  blue: '#1d4ed8',
  pink: '#f4a0b8',
  black: '#1a1a1a',
};

export const SPOTS = {
  brown: { x: BAULK, y: TABLE_H / 2 },
  yellow: { x: BAULK, y: TABLE_H / 2 + D_RADIUS },
  green: { x: BAULK, y: TABLE_H / 2 - D_RADIUS },
  blue: { x: TABLE_W / 2, y: TABLE_H / 2 },
  pink: { x: TABLE_W * 0.75, y: TABLE_H / 2 },
  black: { x: TABLE_W - BLACK_FROM_TOP, y: TABLE_H / 2 },
};

// ปากหลุม: หมอนสิ้นสุดที่ระยะ cut จากมุม/กึ่งกลาง แล้วโค้งเข้าหลุมด้วยรัศมี jaw
export const CORNER = { cut: 87, jaw: 60, inset: 18, drop: 50 };
export const MIDDLE = { cut: 98, jaw: 50, inset: 38, drop: 48 };

// x, y คือกลางรูหลุม (อยู่หลังแนวหมอน) ส่วน aimX, aimY คือจุดที่ควรเล็งให้ลูกเข้า
export const POCKETS = [
  corner(0, 0),
  middle(0),
  corner(1, 0),
  corner(0, 1),
  middle(1),
  corner(1, 1),
];

function corner(right, bottom) {
  const sx = right ? -1 : 1;
  const sy = bottom ? -1 : 1;
  const x = right ? TABLE_W : 0;
  const y = bottom ? TABLE_H : 0;
  return {
    kind: 'corner',
    x: x - sx * CORNER.inset,
    y: y - sy * CORNER.inset,
    r: CORNER.drop,
    aimX: x + sx * 14,
    aimY: y + sy * 14,
  };
}

function middle(bottom) {
  const sy = bottom ? -1 : 1;
  const y = bottom ? TABLE_H : 0;
  return {
    kind: 'middle',
    x: TABLE_W / 2,
    y: y - sy * MIDDLE.inset,
    r: MIDDLE.drop,
    aimX: TABLE_W / 2,
    aimY: y,
  };
}

export const THAI_BALL = {
  cue: 'ขาว',
  red: 'แดง',
  yellow: 'เหลือง',
  green: 'เขียว',
  brown: 'น้ำตาล',
  blue: 'น้ำเงิน',
  pink: 'ชมพู',
  black: 'ดำ',
  colour: 'สี',
};

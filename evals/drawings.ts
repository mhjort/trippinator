// Five characters and five objects, drawn the way a person might, for playing whole sessions.
import { oval, type Point, sharp, through } from "../src/engine/geometry.ts";

type Pen = "Ink" | "Red" | "Blue" | "White";
export type Sketch = [Pen, Point[]][];
const o = (x: number, y: number, a: number, b = a) => through(...oval(x, y, a, b, 28));
const l = (...p: Point[]) => through(...sharp(p));

export const cast: Record<string, { sketch: Sketch; seen: string; object: Sketch; talk: string }> = {
  car: {
    seen: "a car with two wheels, a driver's window and a headlight",
    sketch: [["Red", l([300, 380], [300, 330], [350, 325], [385, 280], [480, 280], [520, 325], [570, 335], [570, 380], [300, 380])], ["Ink", o(360, 385, 28)], ["Ink", o(510, 385, 28)], ["Ink", l([360, 385], [382, 385])], ["Ink", l([510, 385], [510, 363])], ["Blue", l([395, 320], [405, 292], [440, 292], [440, 320], [395, 320])]],
    object: [["Ink", through([700, 540], [700, 440], [760, 440], [760, 540])]],
    talk: "it is afraid of motorways",
  },
  ship: {
    seen: "a sailing boat with a mast, a sail and a flag",
    sketch: [["Ink", l([280, 330], [620, 330], [560, 410], [340, 410], [280, 330])], ["Ink", l([450, 330], [450, 160])], ["Blue", l([455, 170], [560, 300], [455, 300], [455, 170])], ["Red", l([450, 160], [410, 172], [450, 184])]],
    object: [["Red", o(720, 500, 40)]],
    talk: "the captain has never seen the sea",
  },
  bird: {
    seen: "a bird with a beak and a raised wing, no legs",
    sketch: [["Blue", o(430, 300, 70, 40)], ["Blue", o(510, 260, 26)], ["Ink", l([420, 290], [350, 200], [320, 230], [400, 300])], ["Red", l([536, 262], [560, 268], [536, 274])], ["Ink", o(516, 254, 3)]],
    object: [["Ink", through([700, 540], [700, 400], [780, 400], [780, 540], [700, 540])]],
    talk: "she is late for the south",
  },
  ball: {
    seen: "a red ball with two eyes and a smile",
    sketch: [["Red", o(400, 260, 70)], ["Ink", o(375, 245, 7)], ["Ink", o(420, 245, 7)], ["Ink", through([375, 285], [400, 300], [425, 285])]],
    object: [["Ink", through([620, 420], [760, 480], [860, 420])]],
    talk: "it has never been on holiday",
  },
  faceless: {
    seen: "a stick figure with a blue head and no face at all",
    sketch: [["Blue", o(450, 190, 55, 50)], ["Ink", l([450, 240], [452, 370])], ["Ink", l([448, 280], [380, 330])], ["Ink", l([454, 282], [520, 325])], ["Ink", l([452, 370], [405, 470])], ["Ink", l([452, 370], [500, 472])]],
    object: [["Red", o(700, 480, 30, 30)]],
    talk: "it is a planet",
  },
  cat: {
    seen: "a cat with a very long curly tail, whiskers and pointed ears",
    sketch: [
      ["Ink", o(420, 330, 95, 45)], ["Ink", o(530, 265, 42, 36)],
      ["Ink", l([500, 240], [500, 200], [522, 232])], ["Ink", l([540, 231], [562, 198], [564, 242])],
      ["Ink", o(518, 260, 4)], ["Ink", o(546, 260, 4)],
      ["Ink", l([556, 274], [610, 266])], ["Ink", l([556, 280], [612, 286])],
      ["Ink", l([360, 362], [352, 440])], ["Ink", l([392, 372], [392, 442])], ["Ink", l([450, 372], [452, 440])], ["Ink", l([482, 360], [492, 440])],
      ["Ink", through([328, 320], [270, 280], [240, 200], [270, 140], [320, 150], [325, 190], [295, 200])],
    ],
    object: [["Blue", l([640, 520], [660, 480], [740, 480], [760, 520], [640, 520])], ["Ink", o(700, 465, 12, 6)]],
    talk: "she stole that from a bishop",
  },
  robot: {
    seen: "a square robot with one eye, an antenna and three legs",
    sketch: [
      ["Ink", l([400, 260], [520, 260], [520, 390], [400, 390], [400, 262])], ["Ink", l([425, 190], [495, 190], [495, 255], [425, 255], [425, 192])],
      ["Red", o(460, 220, 14)], ["Ink", l([460, 190], [460, 140])], ["Red", o(460, 130, 9)],
      ["Ink", l([418, 392], [410, 480])], ["Ink", l([460, 392], [460, 482])], ["Ink", l([502, 392], [512, 480])],
      ["Ink", l([398, 300], [340, 340])],
    ],
    object: [["Red", o(700, 440, 34, 42)], ["Ink", through([700, 482], [708, 505], [696, 530], [704, 555])]],
    talk: "the balloon is his boss",
  },
  octopus: {
    seen: "a round head with a sad mouth and eight dangling legs",
    sketch: [
      ["Blue", o(460, 250, 100, 80)], ["Ink", o(430, 235, 8)], ["Ink", o(490, 235, 8)], ["Ink", through([430, 290], [460, 272], [490, 290])],
      ...[380, 402, 424, 446, 470, 494, 518, 540].map((x, i): Sketch[number] => ["Blue", through([x, 312 + (i > 0 && i < 7 ? 12 : -6)], [x - 10 + i * 2, 370], [x + 8, 420], [x - 4 + i, 470])]),
    ],
    object: [["Ink", l([640, 540], [640, 440], [770, 440], [770, 540], [640, 540])], ["Ink", l([680, 440], [660, 400])], ["Ink", l([730, 440], [755, 398])], ["White", l([655, 455], [755, 455], [755, 525], [655, 525], [655, 455])]],
    talk: "it only shows the weather from 1987",
  },
  snowman: {
    seen: "a snowman of three balls with a red hat, buttons and no legs",
    sketch: [
      ["Ink", o(460, 400, 75, 68)], ["Ink", o(460, 285, 52, 48)], ["Ink", o(460, 200, 36, 34)],
      ["Red", l([420, 168], [500, 168])], ["Red", l([435, 166], [435, 120], [485, 120], [485, 166])],
      ["Ink", o(448, 194, 3)], ["Ink", o(472, 194, 3)], ["Red", l([460, 202], [490, 208], [461, 210])], ["Ink", o(460, 275, 4)], ["Ink", o(460, 300, 4)],
      ["Ink", l([410, 280], [340, 230])], ["Ink", l([510, 280], [580, 235])],
    ],
    object: [["Red", through([660, 540], [650, 500], [680, 470], [690, 430], [710, 470], [740, 500], [730, 540], [660, 540])]],
    talk: "he is in love with the fire",
  },
  longNeck: {
    seen: "an animal with an enormous neck, a tiny head and very short legs",
    sketch: [
      ["Ink", o(400, 420, 90, 42)], ["Ink", l([465, 392], [560, 130])], ["Ink", o(572, 116, 20, 14)], ["Ink", o(576, 112, 2)],
      ["Ink", l([340, 452], [340, 480])], ["Ink", l([370, 460], [370, 482])], ["Ink", l([430, 460], [430, 482])], ["Ink", l([460, 452], [460, 480])],
      ["Red", o(380, 415, 10)], ["Red", o(415, 425, 10)], ["Red", o(400, 400, 8)],
    ],
    object: [["Ink", l([660, 540], [660, 420], [700, 380], [740, 420], [740, 540], [660, 540])], ["Ink", l([690, 540], [690, 500], [712, 500], [712, 540])]],
    talk: "nobody has ever told her about ceilings",
  },
};

// The second drawing is something that moves by itself.
cast.catAndCar = {
  ...cast.cat,
  object: [["Red", l([660, 480], [660, 440], [700, 435], [720, 405], [780, 405], [800, 435], [830, 445], [830, 480], [660, 480])], ["Ink", o(695, 482, 18)], ["Ink", o(795, 482, 18)]],
};
cast.robotAndBird = { ...cast.robot, object: [["Blue", o(760, 320, 40, 24)], ["Blue", o(808, 296, 16)], ["Ink", l([755, 312], [720, 260], [700, 280])], ["Red", l([824, 296], [840, 300], [824, 304])]] };
/** Two rounded blocks, a barrel and tracks. */
cast.tank = {
  seen: "a tank with a turret, a barrel and tracks",
  sketch: [["Blue", l([330, 400], [340, 330], [560, 325], [580, 400], [330, 400])], ["Blue", l([390, 325], [400, 275], [500, 272], [510, 325], [390, 325])], ["Blue", l([505, 290], [650, 268], [652, 284], [508, 308])], ["Ink", l([340, 402], [330, 430], [360, 455], [560, 452], [585, 428], [575, 402])], ["Ink", o(380, 430, 16)], ["Ink", o(530, 428, 16)]],
  object: [["Red", o(740, 500, 34)]],
  talk: "this is a tank war game",
};

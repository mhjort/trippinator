// Proposals as an agent would write them: one good, many bad.
const wrap = (o: Record<string, string>) =>
  `({ ${Object.entries({ ghost: "pen.oval(300, 300, 40)", draw: "pen.oval(300, 300, 40)", start: "", step: "", ...o })
    .map(([k, body]) => `${k}(me, ${k === "ghost" || k === "draw" ? "pen, world" : "world, dt"}) { ${body} }`).join(", ")} })`;

export const moth = `({
  ghost(me, pen, world) { this.moth(pen, world, world.hero.x + 80, world.hero.top + 20) },
  start(me, world) {
    me.x = 0; me.n = 0; world.gravity(0.5); world.speed(1.5); world.emote("surprise");
    world.drop([{ colour: "gold", fill: true, points: [[0, 100], [50, 0], [100, 100], [0, 100]] }], { size: 50 });
  },
  step(me, world, dt) { me.x += (world.hero.x - me.x) * dt * 2; me.n += Math.random(); if (world.tap) world.jump(1.2); },
  draw(me, pen, world) { this.moth(pen, world, me.x, world.hero.top - 10); pen.text("n " + me.n.toFixed(3), 300, 250) },
  moth(pen, world, x, y) {
    pen.at(x, y, { flip: world.hero.face < 0, rotate: 0.2 }, () => {
      pen.oval(-11, -4, 12 * (Math.sin(world.t * 18) * 0.5 + 0.8), 9, { colour: "brown", fill: true });
      pen.line([[-2, -11], [-7, -20]], { width: 3 });
    });
  },
})`;

/** Code, and what its author should be told. */
export const bad: Record<string, [code: string, problem: RegExp]> = {
  "does not parse": ["({ ghost( })", /ghost: /],
  "is not an object": ["42", /must be one object/],
  "has no draw": ["({ ghost() {} })", /draw\(me, pen, world\) is missing/],
  "throws at once": [wrap({ ghost: "me.a.b.c" }), /ghost: .*(line 1)/],
  "throws later": [wrap({ step: "me.n = (me.n || 0) + 1; if (me.n > 60) me.oops.x = 1" }), /after the yes: /],
  "loops forever": [wrap({ step: "for (;;) {}" }), /takes too long/],
  "loops forever while loading": ["(() => { for (;;) {} })()", /takes too long/],
  "eats memory": [wrap({ step: "me.q = me.q || []; for (;;) me.q.push(new Array(1000).fill(1))" }), /takes too long|out of memory/],
  "recurses forever": [wrap({ step: "(function f() { f() })()" }), /stack/],
  "uses the network": [wrap({ step: "fetch('https://example.com')" }), /fetch/],
  "looks for the page": [wrap({ step: "document.body.innerHTML = ''" }), /document/],
  "looks for the machine": [wrap({ step: "process.exit(1)" }), /process/],
  "escapes through a constructor": [wrap({ step: "world.jump.constructor('return this')().process.exit()" }), /after the yes: /],
  "draws nothing": [wrap({ ghost: "" }), /draws nothing/],
  "draws off the screen": [wrap({ ghost: "pen.oval(-900, 10, 20)" }), /draws nothing/],
  "disappears after the yes": [wrap({ draw: "" }), /nothing to see/],
  "draws with NaN": [wrap({ ghost: "pen.oval(world.nope, 10, 20)" }), /x must be a number/],
  "draws far too much": [wrap({ draw: "for (let i = 0; i < 400; i++) pen.line([[1, 1], [2, 2]])" }), /too many drawings|takes too long/],
  "invents a colour": [wrap({ ghost: "pen.oval(300, 300, 40, { colour: 'mauve' })" }), /unknown colour mauve/],
  "changes the world before the yes": [wrap({ ghost: "world.jump(); pen.oval(300, 300, 40)" }), /may only draw/],
  "tampers with the machinery": [wrap({ step: "globalThis.__run = () => 'not json'" }), /after the yes: /],
};

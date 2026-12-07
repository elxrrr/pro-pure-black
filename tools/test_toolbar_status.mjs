import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { STATUS_KEYS, STATUS_LOGO_GAP, normaliseStatusOptions, statusLayout, statusLogoOffset } from '../docs/status.js';
import { applyToolbar, resolveToolbarState } from '../docs/toolbar.js';
import { toolbarFit } from '../docs/display.js';
import { applyLogoXml } from '../docs/logo-skin.js';

const source = readFileSync(new URL('../skin/Pro.xml', import.meta.url), 'utf8');
const nativeWidths = { master: 160, cpu: 50, battery: 50, clock: 76 };

function group(text, name) {
  const start = text.indexOf(`<group name="${name}"`);
  assert.ok(start >= 0, `Missing ${name}`);
  const tokens = /<group\b(?:"[^"]*"|'[^']*'|[^'">])*?>|<\/group>/g;
  tokens.lastIndex = start;
  let depth = 0;
  for (let match; (match = tokens.exec(text));) {
    if (match[0] === '</group>') depth--;
    else if (!match[0].endsWith('/>')) depth++;
    if (!depth) return text.slice(start, tokens.lastIndex);
  }
  assert.fail(`Incomplete ${name}`);
}

const cases = Array.from({ length: 16 }, (_, mask) => Object.fromEntries(STATUS_KEYS.map((key, bit) => [key, Boolean(mask & (1 << bit))])));

test('status options preserve old defaults, validate booleans and share exact native geometry', () => {
  assert.deepEqual(normaliseStatusOptions(), { master: true, cpu: true, battery: true, clock: true });
  assert.deepEqual(normaliseStatusOptions({ cpu: false, account: true }), { master: true, cpu: false, battery: true, clock: true });
  for (const invalid of [null, [], 'none']) assert.throws(() => normaliseStatusOptions(invalid), /object/);
  for (const key of STATUS_KEYS) assert.throws(() => normaliseStatusOptions({ [key]: 0 }), /on or off/);
  assert.throws(() => statusLayout({}, { batteryAvailable: 1 }), /on or off/);
  assert.deepEqual(statusLayout().positions, { master: 10, cpu: 170, battery: 220, clock: 260 });
  assert.equal(statusLayout().width, 336);
  const minimal = { master: true, cpu: false, battery: false, clock: true };
  assert.deepEqual(statusLayout(minimal).positions, { master: 10, cpu: null, battery: null, clock: 160 });
  assert.equal(statusLayout(minimal).width, 236);
  assert.equal(statusLayout({}, { batteryAvailable: false }).width, 286);
});

test('skin provides in-skin Status Bar menu toggles and all dynamic status subsets cleanly', () => {
  const menus = [...source.matchAll(/<submenu text="Status Bar" localize="false">([\s\S]*?)<\/submenu>/g)];
  assert.equal(menus.length, 2, 'Both Mac and PC layout menus include Status Bar');
  for (const menu of menus) {
    for (const key of STATUS_KEYS) {
      assert.ok(menu[1].includes(`toggle '@$pureblack_hide_${key}' & load_skin`));
      assert.ok(menu[1].includes(`check="var_equal '@$pureblack_hide_${key}' 0"`));
    }
  }
  for (const platform of ['mac', 'pc']) {
    const toolbar = group(source, `pureblack_toolbar_${platform}`);
    const status = group(toolbar, 'topbar_status');
    assert.ok(status.includes('source="get_vu_meter_left \'master\'"'));
    assert.ok(status.includes('source="get_vu_meter_right \'master\'"'));
    assert.ok(status.includes('source="get_limiter"'));
    assert.ok(status.includes('source="get_cpu"'));
    assert.ok(status.includes('source="get_battery"'));
    assert.ok(status.includes('source="get_battery & param_smaller 20% ? blink : off"'));
    assert.ok(status.includes('<off x="227" y="152"/>'));
    assert.ok(status.includes('action="get_clock"'));
    assert.ok(status.includes('format="%counter"'));
    // 15 background/divider groups + 1 master + 2 cpu + 4 battery + 8 clock = 30 conditional groups inside topbar_status
    const condGroups = [...status.matchAll(/<group condition="[^"]*pureblack_hide_/g)];
    assert.equal(condGroups.length, 30, `${platform}: expected 30 conditional status groups`);
    assert.ok(!/(?<!\r)\n/.test(status));
  }
});

test('toolbar exports preserve the dynamic native status block across account and platform configurations', () => {
  for (const account of [false, true]) {
    const output = applyToolbar(source, { account });
    for (const platform of ['mac', 'pc']) {
      const toolbar = group(output, `pureblack_toolbar_${platform}`);
      const native = group(group(source, `pureblack_toolbar_${platform}`), 'topbar_status');
      const status = group(toolbar, 'topbar_status');
      assert.equal(status, native);
      assert.ok(!/(?<!\r)\n/.test(status));
    }
    assert.equal(group(output, 'beat_matcher'), group(source, 'beat_matcher'));
    assert.equal(group(output, 'beat_matcher_notch'), group(source, 'beat_matcher_notch'));
  }
});

test('status layouts compact controls and dividers with and without a battery', () => {
  for (const options of cases) {
    for (const batteryAvailable of [false, true]) {
      const layout = statusLayout(options, { batteryAvailable });
      const enabled = STATUS_KEYS.filter(key => options[key] && (key !== 'battery' || batteryAvailable));
      assert.deepEqual(layout.items.map(item => item.key), enabled);
      assert.equal(layout.width, enabled.reduce((sum, key) => sum + nativeWidths[key], 0));
      assert.equal(layout.separators.length, Math.max(0, enabled.length - 1));
      for (let index = 0; index < layout.items.length; index++) {
        const item = layout.items[index];
        assert.equal(item.width, nativeWidths[item.key]);
        assert.ok(layout.positions[item.key] >= item.x);
        assert.ok(layout.positions[item.key] < item.x + item.width);
        if (index) {
          assert.equal(item.x, layout.items[index - 1].x + layout.items[index - 1].width);
          assert.equal(layout.separators[index - 1], item.x);
        } else assert.equal(item.x, 0);
      }
    }
  }
});

test('custom logos follow status width in ordinary and Account-left layouts', () => {
  const width = statusLayout().width;
  const offset = width + STATUS_LOGO_GAP;
  for (const account of [false, true]) {
    const requested = { account };
    const output = applyLogoXml(applyToolbar(source, requested), 428, requested);
    for (const [platform, statusX] of [['mac', 195], ['pc', 100]]) {
      const native = group(output, 'topbar').match(new RegExp(`<group name="applicationbuttons" condition="is_${platform}">[\\s\\S]*?<!-- END PURE BLACK CUSTOM LOGO -->`))[0];
      assert.ok(native.includes(`<pos x="${statusX + offset}" y="13"/>`));
      if (platform === 'mac' && account) assert.ok(native.includes(`<pos x="${327 + offset}" y="13"/>`));
      assert.ok(native.includes('<size width="72" height="17"/>'));
    }
    for (const fullscreen of [false, true]) {
      const state = resolveToolbarState(requested, { width: 1440, fullscreen });
      assert.equal(state.statusWidth, width);
      assert.deepEqual(state.statusLayout, statusLayout());
      assert.equal(state.statusX, account && !fullscreen ? 327 : 195);
      assert.equal(state.logoX, state.statusX + offset);
      const fit = toolbarFit(requested, undefined, { width: 1440, fullscreen });
      assert.equal(fit.logoX, state.logoX);
      assert.equal(fit.statusWidth, width);
    }
  }
});

test('uploaded logo gap matches the native Mac logo-to-status gap for every nonempty status selection', () => {
  const nativeLogo = source.match(/<group name="applicationbuttons" condition="is_mac">\s*<logo>[\s\S]*?<\/logo>/)[0];
  const left = Number(nativeLogo.match(/<pos x="(\d+)"/)[1]);
  const width = Number(nativeLogo.match(/<size width="(\d+)"/)[1]);
  const statusX = Number(group(source, 'topbar_status').match(/^<group name="topbar_status" x="(\d+)"/)[1]);
  const nativeGap = statusX - (left + width);
  assert.equal(nativeGap, 23);
  assert.equal(STATUS_LOGO_GAP, nativeGap);
  for (const options of cases) {
    const statusWidth = statusLayout(options).width;
    assert.equal(statusLogoOffset(options), statusWidth ? statusWidth + nativeGap : 0);
  }
});

test('exported skin retains valid relaxed XML with responsive Account, dynamic status, and logo branches', () => {
  const selected = { account: true, sandbox: true, shoutout: true, scheduler: true };
  const doc = applyLogoXml(applyToolbar(source, selected), 428, selected);
  const result = spawnSync('python3', ['-c', `import json, sys
from html.parser import HTMLParser
class Check(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.stack=[]
    def handle_starttag(self, tag, attrs): self.stack.append(tag)
    def handle_endtag(self, tag): assert self.stack.pop() == tag
parser=Check()
parser.feed(json.load(sys.stdin))
assert not parser.stack
`], { encoding: 'utf8', input: JSON.stringify(doc) });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});

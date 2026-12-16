'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
// TypeScript 7 has a native compiler but no JS compiler API; keep legacy test harness on TS6.
const ts = require('@typescript/typescript6');

const root = path.join(__dirname, '..');

// Transpile the repository's actual TS/TSX source without mounting a browser.
// Inject a tiny React hook harness so a Chrome 150+ Promise return is testable.
function loadSource(relativePath, imports) {
  const sourcePath = path.join(root, relativePath);
  const source = fs.readFileSync(sourcePath, 'utf8');
  const js = ts.transpileModule(source, {
    fileName: sourcePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const wrapper = vm.runInThisContext(
    '(function (require, module, exports) {\n' + js + '\n})',
    { filename: sourcePath, timeout: 1000 },
  );
  wrapper((id) => {
    if (Object.hasOwn(imports, id)) return imports[id];
    throw new Error('Unmocked import ' + id + ' in ' + relativePath);
  }, mod, mod.exports);
  return mod.exports;
}

for (const returnKind of ['Promise (Chrome 150+)', 'undefined (legacy browsers)']) {
  const scrollResult = returnKind.startsWith('Promise') ? Promise.resolve() : undefined;

  test('useScrollToBottom effect stays void when scrolling returns ' + returnKind, () => {
    const effects = [];
    const calls = [];
    const react = {
      useEffect(fn) { effects.push(fn); },
    };
    const { useScrollToBottom } = loadSource('src/hooks/useScrollToBottom.ts', {
      react,
    });
    const element = {
      scrollIntoView(options) {
        calls.push(options);
        return scrollResult;
      },
    };
    useScrollToBottom(element);
    assert.equal(effects.length, 1);
    assert.equal(effects[0](), undefined, 'React effect must return void, not a scroll Promise');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].behavior, 'smooth');
  });

  test('TerminalContainer effect stays void when scrolling returns ' + returnKind, () => {
    const effects = [];
    const calls = [];
    const element = {
      scrollIntoView(options) {
        calls.push(options);
        return scrollResult;
      },
    };
    const react = {
      useRef(initial) { return { current: initial === null ? element : initial }; },
      useState(initial) { return [typeof initial === "function" ? initial() : initial, () => {}]; },
      useEffect(fn) { effects.push(fn); },
    };
    class PromptSession {
      constructor() {
        this.promptText = '';
        this.showCursor = true;
        this.enterPressed = false;
      }
    }
    const { default: TerminalContainer } = loadSource(
      'src/components/terminal/TerminalContainer.tsx',
      {
        react,
        'react/jsx-runtime': { jsx() { return null; }, jsxs() { return null; } },
        '../../hooks/useKeyboardInput': { useKeyboardInput() { return 'x'; } },
        '../../hooks/useScrollToBottom': { useScrollToBottom() {} },
        '../../hooks/useIsMobile': { useIsMobile() { return false; } },
        '../../classes/prompt-session': PromptSession,
        '../../const/commands': { motdText() { return 'Message of the day'; } },
        './Prompt': { default() {} },
        './TerminalTitle': { default() {} },
        './ResultDiv': { default() {} },
        './TransparencyResult': { default() {} },
        '../../const/policy-commands': { isTransparencyCommand() { return false; } },
      },
    );
    TerminalContainer();
    assert.equal(effects.length, 1);
    assert.equal(effects[0](), undefined, 'React effect must return void, not a scroll Promise');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].behavior, 'smooth');
  });
}


test('CONOTA policy commands preserve original WHOIS markup and spacing',()=>{
  const policy=loadSource('src/const/policy-commands.ts',{});
  const profs=loadSource('src/const/proflist.ts',{});
  const links=loadSource('src/const/linklist.ts',{});
  const commands=loadSource('src/const/commands.ts',{'./proflist':profs,'./linklist':links,'./policy-commands':policy});
  const whois=commands.getCommandByName('!whois!');
  const signature=whois.match(/&nbsp;Regards,<br>\n  &nbsp;<a[^>]+>Prof\. NOTA<\/a><br \/>\n  <br \/><br \/>/)[0];
  for(const cmd of ['!privacy!','!terms!','!transparancy!']){
    const html=commands.getCommandByName(cmd);
    assert.ok(commands.getCommandNames().includes(cmd));
    assert.ok(profs.profs.some(p=>p.name===cmd));
    assert.match(html,/^\n  <span class="terminal-title">==== .+ =======<\/span><br \/>\n  <br \/>\n  &nbsp;Hi, we are /);
    assert.ok(html.includes(signature));
    assert.ok(html.includes('==== 47 - <span class="terminal-bold"'));
    assert.ok(html.endsWith(cmd+'</span> =======</span>\n  '));
    assert.match(html,/<br \/><br \/>\n  &nbsp;[^\n]+\.\.\.<br \/>\n  <br \/>/);
  }
  assert.equal(commands.getCommandByName('!transparency!'),commands.getCommandByName('!transparancy!'));
  assert.equal(policy.policyRouteCommand('/privacy-preview.html'),'!privacy!');
  assert.equal(policy.policyRouteCommand('/terms'),'!terms!');
  assert.equal(policy.policyRouteCommand('/transparency'),'!transparancy!');
  const receipt={snapshot_day:'2026-12-01',model:'Dola-Seed-2.0-mini 260428',canonical_version:'v1.0',policy_version:'v1.0',policy_effective:false,counts_suppressed:true};
  assert.ok(policy.readTransparencyReceipt(receipt));
  assert.equal(policy.readTransparencyReceipt({...receipt,model:'<img src=x>'}),null);
  assert.equal(policy.readTransparencyReceipt({...receipt,counts_suppressed:false}),null);
  assert.match(policy.transparencyText('unavailable'),/Daily receipt unavailable\. No data assumed\./);
  assert.match(policy.transparencyText('available',policy.readTransparencyReceipt(receipt)),/Suppressed — privacy threshold pending/);
});


test('NOTAGENT reply formatting follows CONOTA without modifying source text',()=>{
 const {notaReply,showNotaSignature}=loadSource('src/const/nota-reply.ts',{});
 const source='OiOi!\r\n\r\nFirst paragraph.\r\n\r\nWhat we do...\r\n\r\nSecond paragraph.';
 assert.deepEqual(notaReply(source,false),{greeting:'OiOi!',body:'First paragraph.\n\n\n\u00a0What we do...\n\nSecond paragraph.'});
 assert.deepEqual(notaReply('Plain answer.',false),{greeting:'OiOi!',body:'Plain answer.'});
 assert.deepEqual(notaReply('Hi, we are Prof. NOTA!\n\nAnswer.',false),{greeting:'Hi, we are Prof. NOTA!',body:'Answer.'});
 assert.deepEqual(notaReply('Halo!',false),{greeting:'Halo!',body:''});
 assert.deepEqual(notaReply('',true),{greeting:'',body:'…'});
 assert.equal(notaReply('First fragment',true).body,'First fragment');
 const code='```\nSome heading...\n\n  let x = 1;\n```';
 assert.equal(notaReply(code,false).body,code);
 assert.equal(notaReply('<img src=x onerror=alert(1)>',false).body,'<img src=x onerror=alert(1)>');
 assert.equal(showNotaSignature('Body','pending','stop'),false);
 assert.equal(showNotaSignature('Body','incomplete','stop'),false);
 assert.equal(showNotaSignature('Body','complete','length'),false);
 assert.equal(showNotaSignature('Body','complete','content_filter'),false);
 assert.equal(showNotaSignature('','complete','stop'),false);
 assert.equal(showNotaSignature('Body','complete','stop'),true);
});

test('NOTAGENT account intent is local, bounded, and not a general command interpreter',()=>{
 const {accountAction}=loadSource('src/const/notagent-actions.ts',{});
 assert.equal(accountAction('Who am I?'),'Identity');
 assert.equal(accountAction('How many tokens have I used?'),'Usage');
 assert.equal(accountAction('What agreements have I accepted?'),'Agreements');
 assert.equal(accountAction('Show me my agreement receipts.'),'Receipts');
 assert.equal(accountAction('I want to sign out.'),'Sign out');
 assert.equal(accountAction('Who are you?'),undefined);
 assert.equal(accountAction('withdraw ai consent'),undefined);
 assert.equal(accountAction('show another member receipts'),undefined);
 assert.equal(accountAction('explain the usage of this code'),undefined);
});

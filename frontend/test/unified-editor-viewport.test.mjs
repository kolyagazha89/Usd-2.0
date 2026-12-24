import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { followUnifiedEditorEdits, unifiedCaretScrollDelta } from "../src/garage-journal/unified-editor-viewport.ts";

function writer(t, {container = false, formattingTop} = {}) {
  const {window} = new JSDOM(
    "<main class='journal-writing-surface'><header class='journal-writer-header'></header><div id='scroll'><div id='editor' tabindex='0' contenteditable='true'><p>Начало</p><p>Продолжение</p></div></div></main>",
  );
  const {document} = window;
  const editor = document.querySelector("#editor");
  const owner = document.querySelector("#scroll");
  const header = document.querySelector("header");
  header.getBoundingClientRect = () => ({top: 0, bottom: 60, height: 60});
  owner.getBoundingClientRect = () => ({top: 66, bottom: 266, height: 200});
  const viewport = Object.assign(new window.EventTarget(), {offsetTop: 0, height: 640, scale: 1});
  Object.defineProperties(window, {innerHeight: {value: 640}, innerWidth: {value: 375}, visualViewport: {value: viewport}});
  Object.defineProperties(document.documentElement, {scrollHeight: {value: 2000, configurable: true}, clientHeight: {value: 640, configurable: true}});
  Object.defineProperty(document, "scrollingElement", {value: document.documentElement});
  const calls = [];
  let scrollY = 0;
  Object.defineProperties(window, {scrollY: {get: () => scrollY}, scrollBy: {value: (request) => { calls.push(request); scrollY += request.top; }}});
  Object.defineProperties(owner, {scrollBy: {value: (request) => { calls.push(request); owner.scrollTop += request.top; }}, clientHeight: {value: 200}, scrollHeight: {value: 800}});
  const frames = new Map();
  let next = 0;
  let now = 0;
  Object.defineProperty(window.performance, "now", {value: () => now});
  window.requestAnimationFrame = (fn) => { frames.set(++next, fn); return next; };
  window.cancelAnimationFrame = (id) => frames.delete(id);

  let caret = {top: 206, bottom: 224};
  let measurements = 0;
  const view = {
    composing: false,
    isDestroyed: false,
    dom: editor,
    hasFocus: () => document.activeElement === editor,
    coordsAtPos: () => {
      measurements++;
      const top = caret.top - (container ? owner.scrollTop : scrollY);
      return {top, bottom: top + caret.bottom - caret.top};
    },
    state: {selection: {empty: true, head: 2}},
  };

  let suspended = false;
  const bar = formattingTop === undefined ? undefined : window.document.createElement('div');
  if (bar) bar.getBoundingClientRect = () => ({top:formattingTop,bottom:formattingTop+48,height:48});
  const stop = followUnifiedEditorEdits(view, {scrollContainer: container ? owner : undefined,
    formattingBar:()=>bar??null,isSuspended: () => suspended});
  t.after(() => { stop(); window.close(); });
  const flush = () => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((frame) => frame());
  };
  const emit = (name, options = {}) => editor.dispatchEvent(new window.Event(name, {bubbles: true, ...options}));
  const changeViewport = (next, type = "resize") => {
    Object.assign(viewport, next);
    viewport.dispatchEvent(new window.Event(type));
  };
  const focus = () => {
    editor.focus();
    document.getSelection().collapse(editor.firstChild.firstChild, 2);
  };
  const insert = (eventType = "input", inputType = "insertText", isComposing = false) => {
    editor.dispatchEvent(new window.InputEvent(eventType, {bubbles: true, inputType, isComposing}));
  };
  const key = (key, extra = {}) => editor.dispatchEvent(new window.KeyboardEvent("keydown", {bubbles: true, key, ...extra}));
  return {window, document, editor, viewport, calls, view, insert, key, focus, flush, changeViewport, emit, stop,
    caret: (top, bottom) => { caret = {top, bottom}; },
    time: (value) => { now = value; },
    suspend: (value) => { suspended = value; },
    measurements: () => measurements,
  };
}

test("calculates a minimal move only when the line crosses the real visible bounds", () => {
  const visible = {top: 80, bottom: 390};
  assert.equal(unifiedCaretScrollDelta({top: 140, bottom: 158}, visible), 0);
  assert.equal(unifiedCaretScrollDelta({top: 361, bottom: 380}, visible), 9);
  assert.equal(unifiedCaretScrollDelta({top: 75, bottom: 93}, visible), -13);
  assert.equal(unifiedCaretScrollDelta({top: 10, bottom: 125}, {top: 80, bottom: 80}), 0);
  assert.equal(unifiedCaretScrollDelta({top: NaN, bottom: 120}, visible), 0);
  assert.equal(unifiedCaretScrollDelta({top: 353, bottom: 371.8}, visible), 0);
});

test("focus, viewport panning and an asynchronous image layout change cannot arm scrolling", (t) => {
  const w = writer(t);
  w.focus();
  w.changeViewport({height: 320});
  w.caret(390, 410);
  w.changeViewport({offsetTop: 10}, "scroll");
  w.flush();
  assert.equal(w.measurements(), 0);
  assert.deepEqual(w.calls, []);
});

test("input tracks a keyboard that settles after the edit, uses real offsets and coalesces frames", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(304, 324);
  w.insert("beforeinput");
  w.insert();
  w.flush();
  assert.equal(w.measurements(), 1);
  assert.deepEqual(w.calls, []);
  w.changeViewport({height: 290, offsetTop: 34});
  w.flush();
  assert.deepEqual(w.calls, [{top: 20, behavior: "instant"}]);
});

test("measures the line under the sticky heading and only scrolls the configured container", (t) => {
  const w = writer(t, {container: true});
  w.focus();
  w.changeViewport({height: 320});
  w.caret(246, 264);
  w.insert();
  w.flush();
  assert.deepEqual(w.calls, [{top: 16, behavior: "instant"}]);
  assert.equal(w.window.scrollY, 0);
  assert.equal(w.document.querySelector("#scroll").scrollTop, 16);

  const plain = writer(t);
  plain.focus();
  plain.caret(62, 80);
  plain.insert();
  plain.flush();
  assert.deepEqual(plain.calls, [{top: -6, behavior: "instant"}]);
});

test("keeps the active line clear of both bars only when they are stuck together", (t)=>{
 const stuck=writer(t,{formattingTop:60});
 stuck.focus();stuck.caret(90,108);stuck.insert();stuck.flush();
 assert.deepEqual(stuck.calls,[{top:-26,behavior:'instant'}]);
 const normal=writer(t,{formattingTop:140});
 normal.focus();normal.caret(90,108);normal.insert();normal.flush();
 assert.deepEqual(normal.calls,[]);
});

test("an edit after manual scrolling can be followed, but pending edits do not hijack wheel, drag or page keys", (t) => {
  for (const manual of ["wheel", "pointerdown", "touchmove", "PageDown", "ArrowDown"]) {
    const w = writer(t);
    w.focus();
    w.caret(408, 430);
    w.insert();
    if (manual.endsWith("Down")) w.key(manual);
    else w.window.dispatchEvent(new w.window.Event(manual));
    w.changeViewport({height: 290});
    w.flush();
    assert.deepEqual(w.calls, [], manual);
    w.insert();
    w.flush();
    assert.deepEqual(w.calls, [{top: 162, behavior: "instant"}], manual);
  }
});

test("document range and native selection during WebKit selection cannot be moved", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(408, 430);
  w.changeViewport({height: 290});
  w.view.state.selection.empty = false;
  w.insert();
  w.flush();
  assert.deepEqual(w.calls, []);
  w.view.state.selection.empty = true;
  w.insert();
  w.document.getSelection().setBaseAndExtent(w.editor.firstChild.firstChild, 0, w.editor.lastChild.firstChild, 2);
  w.document.dispatchEvent(new w.window.Event("selectionchange"));
  w.flush();
  assert.deepEqual(w.calls, []);
  assert.equal(w.document.getSelection().toString(), "НачалоПр");
});

test("does not scroll the middle of Russian composition, but follows its committed caret", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(408, 430);
  w.changeViewport({height: 290});
  w.emit("compositionstart");
  w.view.composing = true;
  w.insert("input", "insertCompositionText", true);
  w.key("Enter", {isComposing: true});
  w.flush();
  assert.deepEqual(w.calls, []);
  w.view.composing = false;
  w.emit("compositionend");
  w.flush();
  assert.deepEqual(w.calls, [{top: 162, behavior: "instant"}]);
});

test("explicit ProseMirror typing keys arm following; remote or late layout updates do not", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(408, 430);
  w.key("Enter");
  w.changeViewport({height: 310});
  w.flush();
  assert.deepEqual(w.calls, [{top: 142, behavior: "instant"}]);
  w.time(750);
  w.caret(510, 532);
  w.changeViewport({height: 290});
  w.flush();
  assert.equal(w.calls.length, 1);
});

test("does not scroll in preview, when zoomed, after blur, or after cleanup", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(408, 430);
  w.changeViewport({height: 310});
  w.suspend(true);
  w.insert();
  w.flush();
  w.suspend(false);
  w.changeViewport({scale: 1.25});
  w.insert();
  w.flush();
  w.changeViewport({scale: 1});
  w.insert();
  w.editor.blur();
  w.flush();
  w.focus();
  w.insert();
  w.stop();
  w.changeViewport({height: 290});
  w.insert();
  w.flush();
  assert.deepEqual(w.calls, []);
});

test("the keyboard tail is outside the document content and removed when no longer needed", (t) => {
  const w = writer(t);
  w.focus();
  w.caret(408, 430);
  Object.defineProperty(w.document.documentElement, "scrollHeight", {value: 650});
  w.changeViewport({height: 290, offsetTop: 15});
  w.insert();
  w.flush();
  const tail = w.document.querySelector("[data-writing-viewport-tail]");
  assert.equal(tail.parentElement, w.editor.parentElement);
  assert.equal(tail.getAttribute("aria-hidden"), "true");
  assert.equal(tail.style.height, "137px");
  assert.equal(w.editor.children.length, 2);
  w.changeViewport({height: 640, offsetTop: 0});
  assert.equal(tail.isConnected, false);
});

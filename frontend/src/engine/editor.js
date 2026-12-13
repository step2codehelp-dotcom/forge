// The code editor: CodeMirror 6 with the Forge colours. Loaded on demand by the workspace.
import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';

const fromApp = Annotation.define();

function languageFor(path) {
  const p = String(path || '').toLowerCase();
  if (/\.(jsx)$/.test(p)) return javascript({ jsx: true });
  if (/\.(tsx)$/.test(p)) return javascript({ jsx: true, typescript: true });
  if (/\.(ts|mts|cts)$/.test(p)) return javascript({ typescript: true });
  if (/\.(js|mjs|cjs)$/.test(p)) return javascript();
  if (/\.(html?|svelte|vue)$/.test(p)) return html();
  if (/\.(css|scss|less)$/.test(p)) return css();
  if (/\.py$/.test(p)) return python();
  if (/\.json$/.test(p)) return json();
  if (/\.(md|markdown)$/.test(p)) return markdown();
  return [];
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--code-bg)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.7' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--code-bg)', color: 'var(--text-3)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-2)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 24%, transparent)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)', outline: 'none' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--hover)', border: '1px solid var(--line-2)', color: 'var(--text-2)' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', border: '1px solid var(--line-2)', borderRadius: '8px', color: 'var(--text)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent-bg)', color: 'var(--text)' },
  '.cm-panels': { backgroundColor: 'var(--panel-2)', color: 'var(--text)', borderColor: 'var(--line)' },
  '.cm-panels input, .cm-panels button': { fontFamily: 'var(--sans)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--warn) 30%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 40%, transparent)' }
});

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: 'var(--tk-k)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--tk-s)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--tk-c)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: 'var(--tk-n)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--tk-t)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--tk-a)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className, t.typeName, t.definition(t.typeName)], color: 'var(--tk-p)' },
  { tag: [t.heading], color: 'var(--tk-k)', fontWeight: '700' },
  { tag: [t.link, t.url], color: 'var(--tk-p)', textDecoration: 'underline' },
  { tag: [t.emphasis], fontStyle: 'italic' },
  { tag: [t.strong], fontWeight: '700' },
  { tag: [t.invalid], color: 'var(--err)' }
]);

/**
 * Create an editor in `parent`. Returns {setFile, setDoc, setReadOnly, focus, destroy, view}.
 * onChange(text) fires for the person's edits only, not for setDoc/setFile.
 */
export function createEditor(parent, opts) {
  const o = opts || {};
  const lang = new Compartment(), ro = new Compartment();
  const view = new EditorView({
    parent: parent,
    state: EditorState.create({
      doc: o.doc || '',
      extensions: [
        basicSetup,
        theme,
        syntaxHighlighting(colors),
        lang.of(languageFor(o.path)),
        ro.of([EditorState.readOnly.of(!!o.readOnly), EditorView.editable.of(!o.readOnly)]),
        Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { if (o.onRun) o.onRun(); return true; } }, { key: 'Mod-s', run: () => { if (o.onSave) o.onSave(); return true; } }])),
        EditorView.updateListener.of(u => {
          if (u.docChanged && o.onChange && !u.transactions.some(tr => tr.annotation(fromApp))) o.onChange(u.state.doc.toString());
        })
      ]
    })
  });
  return {
    view: view,
    /** Show another file (resets undo history position, language and scroll). */
    setFile(path, doc) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc || '' },
        effects: lang.reconfigure(languageFor(path)),
        selection: { anchor: 0 },
        annotations: fromApp.of(true),
        scrollIntoView: true
      });
      view.scrollDOM.scrollTop = 0;
    },
    /** Replace the text, for example while a draft streams in. follow: keep the end in view. */
    setDoc(doc, follow) {
      const text = doc || '';
      const cur = view.state.doc.toString();
      if (cur === text) return;
      const tr = { annotations: fromApp.of(true) };
      // Streaming appends: only insert the new tail, so the editor doesn't flicker.
      if (text.startsWith(cur)) tr.changes = { from: cur.length, insert: text.slice(cur.length) };
      else tr.changes = { from: 0, to: cur.length, insert: text };
      // Follow the end while it streams, but keep the start of the lines in view: scrolling to the very end
      // of a long last line left the editor scrolled sideways, with the starts of all lines cut off.
      if (follow) { const ls = text.lastIndexOf('\n') + 1; tr.selection = { anchor: ls }; tr.effects = EditorView.scrollIntoView(ls, { y: 'end', x: 'nearest' }); }
      view.dispatch(tr);
    },
    setReadOnly(flag) { view.dispatch({ effects: ro.reconfigure([EditorState.readOnly.of(!!flag), EditorView.editable.of(!flag)]) }); },
    focus() { view.focus(); },
    destroy() { view.destroy(); }
  };
}

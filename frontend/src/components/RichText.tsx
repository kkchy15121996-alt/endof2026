import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import LinkExt from "@tiptap/extension-link";
import ImageExt from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import {
  Bold, Heading2, Heading3, Highlighter, Image as ImageIcon, Italic, Link2, List, ListOrdered, Pilcrow, Table as TableIcon, Underline as UIcon, Undo2, Redo2,
} from "lucide-react";
import { UploadButton } from "@/components/Media";

/** WYSIWYG editor (headings, lists, tables, links, images, colours, highlights). The server sanitizes the HTML. */
export default function RichText({ value, onChange, testid = "rich-text" }: { value: string; onChange: (html: string) => void; testid?: string }) {
  const editor = useEditor({
    extensions: [StarterKit, Underline, LinkExt.configure({ openOnClick: false }), ImageExt, Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
      TextStyle, Color, Highlight.configure({ multicolor: true })],
    content: value || "",
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
    editorProps: { attributes: { class: "prose-notice min-h-[180px] px-4 py-3 outline-none", "data-testid": `${testid}-area` } },
  });
  useEffect(() => {
    if (editor && value !== editor.getHTML() && !editor.isFocused) editor.commands.setContent(value || "");
  }, [value, editor]);
  if (!editor) return null;
  const btn = (active: boolean, onClick: () => void, Icon: typeof Bold, title: string) => (
    <button type="button" title={title} onClick={onClick} className={`rounded-md p-1.5 transition-colors ${active ? "bg-sky-100 text-sky-700" : "text-slate-600 hover:bg-slate-100"}`}><Icon className="size-4" /></button>
  );
  const c = editor.chain().focus();
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid={testid}>
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 p-1.5">
        {btn(editor.isActive("bold"), () => c.toggleBold().run(), Bold, "Bold")}
        {btn(editor.isActive("italic"), () => c.toggleItalic().run(), Italic, "Italic")}
        {btn(editor.isActive("underline"), () => c.toggleUnderline().run(), UIcon, "Underline")}
        {btn(editor.isActive("paragraph"), () => c.setParagraph().run(), Pilcrow, "Paragraph")}
        {btn(editor.isActive("heading", { level: 2 }), () => c.toggleHeading({ level: 2 }).run(), Heading2, "Heading")}
        {btn(editor.isActive("heading", { level: 3 }), () => c.toggleHeading({ level: 3 }).run(), Heading3, "Sub-heading")}
        {btn(editor.isActive("bulletList"), () => c.toggleBulletList().run(), List, "Bullet list")}
        {btn(editor.isActive("orderedList"), () => c.toggleOrderedList().run(), ListOrdered, "Numbered list")}
        {btn(false, () => c.insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(), TableIcon, "Insert table")}
        {editor.isActive("table") && (
          <span className="flex gap-1 text-[11px]">
            <button type="button" className="rounded border px-1.5" onClick={() => c.addRowAfter().run()}>+row</button>
            <button type="button" className="rounded border px-1.5" onClick={() => c.addColumnAfter().run()}>+col</button>
            <button type="button" className="rounded border px-1.5" onClick={() => c.deleteRow().run()}>−row</button>
            <button type="button" className="rounded border px-1.5 text-rose-600" onClick={() => c.deleteTable().run()}>×table</button>
          </span>
        )}
        {btn(editor.isActive("link"), () => { const url = window.prompt("Link URL (https://…)", editor.getAttributes("link").href ?? "https://"); if (url === null) return; if (!url) c.unsetLink().run(); else c.setLink({ href: url, target: "_blank" }).run(); }, Link2, "Link")}
        {btn(false, () => { const url = window.prompt("Image URL"); if (url) c.setImage({ src: url }).run(); }, ImageIcon, "Image by URL")}
        <UploadButton accept="image/*" label="Upload image" onUploaded={(f) => editor.chain().focus().setImage({ src: f.url }).run()} />
        <label title="Text colour" className="flex items-center gap-1 rounded-md px-1 text-xs text-slate-600">A<input type="color" className="size-5 cursor-pointer" onChange={(e) => c.setColor(e.target.value).run()} /></label>
        {btn(editor.isActive("highlight"), () => c.toggleHighlight({ color: "#FEF08A" }).run(), Highlighter, "Highlight notice")}
        {btn(false, () => c.undo().run(), Undo2, "Undo")}
        {btn(false, () => c.redo().run(), Redo2, "Redo")}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}

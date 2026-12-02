import { Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Template } from '@shared/types'
import { deleteTemplate, updateTemplate } from '../../compose/actions'
import { Group } from './controls'

/** Settings > Composing: every saved template, renamed and edited in place, deleted with Undo. */
export function TemplatesGroup({ templates }: { templates: Template[] }) {
  return (
    <Group title="Templates">
      {templates.length === 0 && (
        <div className="st-item">
          <div className="st-item-text">
            <div className="st-item-desc">No templates yet. Save one from a message's ⋮ menu, under Templates.</div>
          </div>
        </div>
      )}
      {templates.map((t) => (
        <TemplateRow key={t.id} template={t} />
      ))}
    </Group>
  )
}

/** One template: name and text are saved when the field loses focus, or when Settings closes. */
function TemplateRow({ template }: { template: Template }) {
  const [name, setName] = useState(template.name)
  const [text, setText] = useState(template.text)
  useEffect(() => setName(template.name), [template.name])
  useEffect(() => setText(template.text), [template.text])

  const commit = () => {
    const nextName = draft.current.name.trim() || template.name
    // A template is its text: emptying it is undone rather than saved (Delete removes one).
    const nextText = draft.current.text.trim() ? draft.current.text : template.text
    if (nextName !== template.name || nextText !== template.text) updateTemplate(template.id, { name: nextName, text: nextText })
    return { nextName, nextText }
  }
  const draft = useRef({ name, text, commit })
  draft.current = { name, text, commit }
  useEffect(() => () => void draft.current.commit(), [])

  const onBlur = () => {
    const { nextName, nextText } = commit()
    setName(nextName)
    setText(nextText)
  }

  return (
    <div className="st-item is-stack st-template">
      <div className="st-template-head">
        <input
          className="st-template-name"
          aria-label="Template name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={onBlur}
        />
        <button className="btn" onClick={() => deleteTemplate(template.id)} aria-label={`Delete template ${template.name}`}>
          <Trash2 size={14} />
          Delete
        </button>
      </div>
      <textarea
        className="signature-input"
        rows={4}
        aria-label={`Text of template ${template.name}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onBlur}
      />
    </div>
  )
}

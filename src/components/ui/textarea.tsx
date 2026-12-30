import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type Ref } from 'react'
import { cn } from '@/lib/utils'

interface TextareaProps extends ComponentPropsWithoutRef<'textarea'> { ref?: Ref<HTMLTextAreaElement> }

/** Room for a few lines. It grows while someone types, so there is nothing to scroll inside it until it is quite tall. */
export function Textarea({ className, rows = 3, ref, ...props }: TextareaProps) {
  const element = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const field = element.current
    if (!field) return
    field.style.height = 'auto'
    // Hidden fields have no height yet. The border is not part of scrollHeight.
    if (field.scrollHeight) field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
  })
  return (
    <textarea ref={node => { element.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node }} rows={rows}
      className={cn('field h-auto max-h-60 resize-none py-2.5 leading-6 md:h-auto', className)} {...props} />
  )
}

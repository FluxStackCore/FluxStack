'use client'
// As peças dos formulários de conta.
import type { ComponentProps } from 'react'
import { useFormStatus } from 'react-dom'

export function Field({ label, ...input }: ComponentProps<'input'> & { label: string }) {
  return <input required placeholder={label} aria-label={label} className="w-full input-theme" {...input} />
}

export const EmailField = ({ label = 'E-mail', ...input }: Partial<ComponentProps<typeof Field>>) => (
  <Field name="email" type="email" label={label} autoComplete="email" maxLength={200} {...input} />
)

export const PasswordField = ({ label = 'Senha', ...input }: Partial<ComponentProps<typeof Field>>) => (
  <Field name="password" type="password" label={label} minLength={6} maxLength={72} {...input} />
)

export function SubmitButton({ secondary, ...button }: ComponentProps<'button'> & { secondary?: boolean }) {
  const { pending } = useFormStatus()
  const colors = secondary ? 'border border-white/20 text-white' : 'bg-white text-black'
  return (
    <button
      disabled={pending}
      className={`h-10 rounded-lg px-5 text-sm font-semibold disabled:opacity-60 ${colors}`}
      {...button}
    />
  )
}

/** O que a ação respondeu, lido em voz alta pelos leitores de tela. */
export function Answer({ error, notice }: { error?: string | undefined; notice?: string | undefined }) {
  if (error) {
    return (
      <p role="alert" className="break-words text-sm text-red-400">
        {error}
      </p>
    )
  }
  return notice ? (
    <p role="status" className="break-words text-sm text-emerald-300">
      {notice}
    </p>
  ) : null
}

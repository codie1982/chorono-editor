'use client'
import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react'

const fieldStyle = 'min-w-0 rounded border border-gray-600 bg-gray-800 px-2 py-1 text-xs text-gray-100 focus-visible:outline focus-visible:outline-blue-400 disabled:opacity-40'

/** Shared native selection primitive. Typed property adapters add expressions
 * above this control. Options, native events and inherited fieldset locks stay
 * with the caller, including transient editing preferences. */
export const SelectControl = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function SelectControl({ className = '', ...props }, ref) {
  return <select {...props} ref={ref} className={fieldStyle + ' ' + className} />
})

/** Compact toggle primitive for lists and typed BooleanInput. Labels remain
 * owned by the caller so native label activation and disabled fieldsets work. */
export const CheckboxControl = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(function CheckboxControl({ className = '', ...props }, ref) {
  return <input {...props} ref={ref} type="checkbox" className={'accent-blue-500 focus-visible:outline focus-visible:outline-blue-400 ' + className} />
})

/** Native string primitive shared by TextInput and immediate search controls.
 * The caller owns commit timing, labels and expression integration. */
export const TextControl = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(function TextControl({ className = '', ...props }, ref) {
  return <input {...props} ref={ref} type="text" className={fieldStyle + ' ' + className} />
})

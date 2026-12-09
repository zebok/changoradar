import clsx, { type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cx(...args: ClassValue[]): string {
  return twMerge(clsx(...args))
}

export const focusRing = [
  'outline outline-offset-2 outline-0 focus-visible:outline-2',
  'outline-teal-600 dark:outline-teal-400',
]

export const focusInput = [
  'focus:ring-2',
  'focus:ring-teal-500/25 dark:focus:ring-teal-400/25',
  'focus:border-teal-600 dark:focus:border-teal-400',
]

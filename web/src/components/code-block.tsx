"use client"

import * as React from "react"
import { Check, Copy } from "lucide-react"
import { cn } from "@/lib/utils"

interface CodeBlockProps {
  code: string
  language?: string
  showLineNumbers?: boolean
  className?: string
  filename?: string
}

export function CodeBlock({
  code,
  language = "bash",
  showLineNumbers = false,
  className,
  filename,
}: CodeBlockProps) {
  const [copied, setCopied] = React.useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code.trim())
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const lines = code.trim().split("\n")

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border border-white/10 bg-zinc-950",
        className,
      )}
    >
      {/* Header bar */}
      <div className="flex items-center justify-between border-b border-white/10 bg-zinc-900/80 px-4 py-2">
        <div className="flex items-center gap-2">
          <div className="flex gap-1.5">
            <span className="size-3 rounded-full bg-zinc-600" />
            <span className="size-3 rounded-full bg-zinc-600" />
            <span className="size-3 rounded-full bg-zinc-600" />
          </div>
          {filename ? (
            <span className="ml-2 font-mono text-xs text-zinc-400">{filename}</span>
          ) : (
            <span className="ml-2 font-mono text-xs uppercase tracking-widest text-zinc-500">
              {language}
            </span>
          )}
        </div>
        <button
          onClick={handleCopy}
          aria-label="Copy code"
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-200 focus-visible:outline focus-visible:outline-ring"
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-green-400" />
              <span className="text-green-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code body */}
      <div className="overflow-x-auto">
        <pre className="p-4 text-sm leading-relaxed">
          <code className="font-mono text-zinc-200">
            {showLineNumbers ? (
              <table className="w-full border-collapse">
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="group/line">
                      <td className="select-none pr-4 text-right font-mono text-xs text-zinc-600 group-hover/line:text-zinc-500">
                        {i + 1}
                      </td>
                      <td className="w-full whitespace-pre">{line}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <span className="whitespace-pre">{code.trim()}</span>
            )}
          </code>
        </pre>
      </div>
    </div>
  )
}

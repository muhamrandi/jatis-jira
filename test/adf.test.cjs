'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { adfToMarkdown } = require('../src/adf.cjs')
const { formatIssueMarkdown } = require('../src/formatters.cjs')

describe('adfToMarkdown', () => {
  it('handles missing or plain string descriptions', () => {
    assert.equal(adfToMarkdown(null), '_No description_')
    assert.equal(adfToMarkdown('   '), '_No description_')
    assert.equal(adfToMarkdown('Plain text issue'), 'Plain text issue')
  })

  it('renders headings, text marks, lists, code blocks, panels, and tables', () => {
    const attachmentById = new Map([
      ['att-1', { id: 'att-1', filename: 'bug.png', localPath: '/tmp/jira/att-1-bug.png' }],
    ])
    const attachmentByName = new Map([
      ['inline.png', { id: 'att-2', filename: 'inline.png', localPath: '/tmp/jira/att-2-inline.png' }],
    ])

    const md = adfToMarkdown(
      {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Repro' }] },
          {
            type: 'orderedList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Open ', marks: [] },
                      { type: 'text', text: 'ModalReport', marks: [{ type: 'code' }] },
                      { type: 'text', text: ' in ', marks: [] },
                      {
                        type: 'text',
                        text: 'DEV',
                        marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Field' }] }] },
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Expected' }] }] },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A|B' }] }] },
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Loading' }] }] },
                ],
              },
            ],
          },
          {
            type: 'panel',
            attrs: { panelType: 'warning' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Watch timeout' }] }],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'ts' },
            content: [{ type: 'text', text: 'const x = 1' }],
          },
          {
            type: 'embedCard',
            attrs: { url: 'https://drive.google.com/file/d/abc/view' },
          },
          {
            type: 'mediaSingle',
            content: [{ type: 'media', attrs: { id: 'att-1', alt: 'bug.png' } }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'mediaInline', attrs: { id: 'media-uuid', alt: 'inline.png' } }],
          },
        ],
      },
      { attachmentById, attachmentByName }
    )

    assert.match(md, /### Repro/)
    assert.match(md, /1\. Open `ModalReport` in \[DEV\]\(https:\/\/example\.com\)/)
    assert.match(md, /\| Field \| Expected \|/)
    assert.match(md, /\| A\\\|B \| Loading \|/)
    assert.match(md, /> \*\*\[WARNING\]\*\*\n> Watch timeout/)
    assert.match(md, /```ts\nconst x = 1\n```/)
    assert.match(md, /- \[https:\/\/drive\.google\.com\/file\/d\/abc\/view\]/)
    assert.match(md, /!\[bug\.png\]\(\/tmp\/jira\/att-1-bug\.png\)/)
    assert.match(md, /!\[inline\.png\]\(\/tmp\/jira\/att-2-inline\.png\)/)
  })

  it('strips ANSI escape sequences and control characters from rendered markdown', () => {
    const dirty = adfToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Safe \u001b[31mRED\u001b[0m\u0007 text\nnext line' }],
        },
      ],
    })
    assert.equal(dirty, 'Safe RED text\nnext line')

    const issueMd = formatIssueMarkdown(
      {
        key: 'PROJ-1',
        fields: {
          summary: 'Title \u001b[2Jspoof',
          status: { name: 'Open' },
          description: 'Desc \u001b]0;pwn\u0007ok',
          comment: { comments: [] },
        },
      },
      'https://support-indivaragroup.atlassian.net'
    )
    assert.match(issueMd, /# PROJ-1: Title spoof/)
    assert.match(issueMd, /Desc ok/)
    assert.doesNotMatch(issueMd, /\u001b/)
  })
})

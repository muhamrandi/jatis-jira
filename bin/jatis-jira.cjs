#!/usr/bin/env node
'use strict'

const { main } = require('../src/cli.cjs')

main().catch((err) => {
  console.error(`jatis-jira failed: ${err?.message || err}`)
  if (err?.status === 401 || err?.status === 403) process.exit(3)
  process.exit(1)
})

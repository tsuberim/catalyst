#!/usr/bin/env node
import { closeDb } from '../sec/db.ts'
import { ensureMacroSynced, syncMacro } from './sync.ts'

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2)

  switch (cmd) {
    case 'sync': {
      const force = args.includes('--force')
      console.log(`Syncing Damodaran macro data${force ? ' (forced)' : ''}…`)
      const summary = await syncMacro(force)
      console.log(
        `OK ERP ${summary.erp.impliedErp.trailingAdjPayout.toFixed(2)}% · ${summary.erp.history?.length ?? 0} history rows · ${summary.countryRisk.rows.length} countries · ${summary.industryBetas.rows.length} industries · ${summary.reitCapRates.rows.length} REIT sectors`,
      )
      break
    }
    case 'ensure': {
      await ensureMacroSynced(args.includes('--force'))
      console.log('Macro cache ready.')
      break
    }
    default:
      throw new Error('Usage: macro sync [--force] | macro ensure [--force]')
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeDb())

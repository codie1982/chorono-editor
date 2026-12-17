import {out} from './desktop.mjs'
import {smoke,resizeWindow} from '../../../packages/desktop/smoke.mjs'
import {exerciseDocuments} from '../../../packages/desktop/document-smoke.mjs'
// The executable was resolved at import time. Keep screenshots next to the report.
process.env.CHORONO_DESKTOP_OUTPUT_ROOT=out
if(process.argv[2]==='document-lifecycle') await smoke(ctx=>exerciseDocuments(ctx,out,resizeWindow))
else await import('../../../packages/desktop/round3-smoke.mjs')

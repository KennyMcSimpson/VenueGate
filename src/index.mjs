// Public programmatic API for VenueGate.
export { parseYaml, stringifyYaml, YamlParseError } from './core/yaml.mjs';
export { redactSecrets, redactManuscript } from './core/redact.mjs';
export { hasUnsafePathTraits, assertSafeRelativePath, resolveContainedPath, isZipSlipEntry } from './core/path-safety.mjs';
export { loadRegistry, findVenue, listVenues, diffVenues, validateRegistry, DEFAULT_REGISTRY_ROOT } from './core/registry.mjs';
export { matchVenuesForManuscript } from './core/venue-matcher.mjs';
export {
  SUPPORTED_INGEST_EXTENSIONS,
  parseZipArchive,
  parseTarArchive,
  extractDocxText,
  extractPdfText,
  extractHtmlText,
  extractRtfText,
  extractIpynbContent,
  flattenVirtualTexProject,
  ingestManuscriptBuffer,
  ingestMultipleBuffers,
  ingestManuscriptPath,
  isRichOrArchiveFilePath
} from './core/ingest.mjs';
export { stripLatexComments, maskVerbatimEnvironments, flattenLatexProject, analyzeLatexDocument, cleanLatexTitle, parseBibtex, checkMathAndEnvBalance, diagnoseLatexLog } from './tier0/latex-parser.mjs';
export { runStatCheck, pValueFromT, pValueFromF, pValueFromR, pValueFromChi2, pValueFromZ } from './tier0/statcheck.mjs';
export { scanCodeForLeakage, scanCodeStringForLeakage } from './tier0/code-leak-scan.mjs';
export { auditCitationsOffline, verifyCitationsOnline } from './tier0/citation-audit.mjs';
export { runTier0Preflight } from './tier0/preflight.mjs';
export { buildFrozenDossier, verifyDossierEnvelope, FACT_PRIORITY_CHAIN } from './council/dossier.mjs';
export {
  VALID_STANCE_SCORES,
  TEN_CHARTER_DIMENSIONS,
  SEVERITY_SCORE_CAPS,
  RUBBER_STAMP_PARAMS,
  parseStructuredSeverities,
  validateSeatBallot,
  aggregateCouncilDecision,
  evaluateRubberStampHealth
} from './council/math-gate.mjs';
export { loadLedger, saveLedger, checkReviewerShopping, getRevisionContext, recordCouncilRun } from './council/ledger.mjs';
export {
  MODEL_PRICING_PER_1M,
  TIER_CONFIGS,
  getPricing,
  choosePoolRouting,
  estimateBudgetBounds,
  computeActualCallCostUsd,
  checkPreFlightBudget,
  checkSeat2CacheTripwire,
  repairAndParseJson
} from './council/budget.mjs';
export { runCouncilReview, sealInitialReviews, COUNCIL_SEAT_ROSTER } from './council/engine.mjs';
export { inspectRegistryFreshness } from './sync/live-sync.mjs';
export { renderHtmlReport, renderReadinessBadgeSvg, buildRevisionPlan, groupTier0Findings } from './report/html-report.mjs';
export { startStudioServer } from './studio/studio-server.mjs';
export { installPlugin } from './install/installer.mjs';

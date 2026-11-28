// Zero-cost ($0.00) deterministic 170-venue recommendation & fit-scoring engine.
// Scores every venue in the VenueGate registry across four transparent axes:
//   1. Domain & Topic Fit (0..45)      — multi-signal lexical & structural alignment across 22 CS/Med topic clusters
//   2. Length & Format Readiness (0..25) — estimated pages/words & mandatory section readiness
//   3. Hard-Gate Survival (0..20)       — fast pre-screen across all 170 venues, exact Tier-0 audit on shortlist
//   4. Prestige & Calibration (0..10)   — CCF-A, CSRankings, Tier S/A tie-breaker

import fs from 'node:fs';
import path from 'node:path';
import { analyzeLatexDocument, flattenLatexProject, isUnsafeTexIncludePath, parseBibtex } from '../tier0/latex-parser.mjs';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { runStatCheck } from '../tier0/statcheck.mjs';
import { redactSecrets } from './redact.mjs';
import { resolveContainedPath } from './path-safety.mjs';
import { ingestManuscriptPath, isRichOrArchiveFilePath } from './ingest.mjs';

const TOPIC_CLUSTERS = [
  {
    id: 'ml_empirical',
    label: 'Machine Learning & Deep Learning',
    terms: [
      ['neural network', 3], ['deep learning', 3], ['transformer', 2.5], ['foundation model', 3],
      ['pretraining', 2.5], ['pre-training', 2.5], ['fine-tuning', 2.5], ['finetuning', 2.5],
      ['reinforcement learning', 3.5], ['policy gradient', 3], ['offline rl', 3], ['world model', 3],
      ['diffusion model', 3], ['flow matching', 3], ['score-based', 2.5], ['representation learning', 3],
      ['self-supervised', 3], ['contrastive learning', 3], ['continual learning', 3], ['meta-learning', 3],
      ['graph neural network', 3], ['gnn', 2], ['lora', 2.5], ['rlhf', 3], ['alignment', 2],
      ['scaling law', 3], ['in-context learning', 3], ['gradient descent', 2], ['generalization', 2],
      ['out-of-distribution', 2.5], ['ood', 1.8], ['federated learning', 2.5], ['bayesian', 2],
      ['variational inference', 2.5], ['latent space', 2], ['backpropagation', 2], ['autoencoder', 2]
    ],
    templateHints: ['neurips', 'iclr', 'icml', 'tmlr', 'jmlr', 'aistats', 'uai']
  },
  {
    id: 'ml_theory',
    label: 'Statistical Learning Theory',
    terms: [
      ['pac bound', 4], ['regret bound', 4], ['sample complexity', 4], ['convergence rate', 3.5],
      ['minimax', 3.5], ['rademacher', 4], ['generalization bound', 4], ['online learning', 3],
      ['multi-armed bandit', 4], ['bandit', 2.5], ['convex optimization', 3], ['non-convex', 2.5],
      ['statistical learning', 3.5], ['lower bound', 3], ['upper bound', 2.5], ['saddle point', 2.5],
      ['neural tangent kernel', 3.5], ['ntk', 2.5], ['concentration inequality', 3.5], ['theorem', 1.5],
      ['lemma', 1.5], ['corollary', 1.5]
    ],
    templateHints: ['colt', 'alt', 'jmlr', 'aistats']
  },
  {
    id: 'ai_general',
    label: 'Artificial Intelligence & Reasoning',
    terms: [
      ['heuristic search', 3.5], ['automated planning', 4], ['classical planning', 4], ['knowledge graph', 3],
      ['constraint satisfaction', 3.5], ['multi-agent', 3], ['neuro-symbolic', 3.5], ['symbolic reasoning', 3.5],
      ['tree search', 3], ['mcts', 2.5], ['knowledge representation', 3.5], ['causal inference', 3],
      ['causal discovery', 3.5], ['decision making', 2], ['autonomous agent', 3], ['agentic', 2.5]
    ],
    templateHints: ['aaai', 'ijcai', 'ecai']
  },
  {
    id: 'cv_vision',
    label: 'Computer Vision & Multimodal',
    terms: [
      ['computer vision', 4], ['image segmentation', 3.5], ['semantic segmentation', 3.5], ['object detection', 3.5],
      ['3d reconstruction', 4], ['stereo matching', 4], ['depth estimation', 3.5], ['disparity', 3],
      ['nerf', 3.5], ['gaussian splatting', 4], ['3dgs', 3.5], ['point cloud', 3.5], ['video generation', 3.5],
      ['video understanding', 3], ['pose estimation', 3.5], ['optical flow', 3.5], ['visual tracking', 3.5],
      ['super-resolution', 3.5], ['image restoration', 3.5], ['image generation', 3], ['vision-language', 3.5],
      ['vlm', 2.5], ['multimodal', 2.5], ['visual grounding', 3], ['monocular', 3], ['camera pose', 3],
      ['imagenet', 2.5], ['coco', 2], ['pixel', 1.5], ['visual', 1.2]
    ],
    templateHints: ['cvpr', 'iccv', 'eccv', 'wacv', 'bmvc', '3dv']
  },
  {
    id: 'graphics_vis',
    label: 'Computer Graphics & Visualization',
    terms: [
      ['ray tracing', 4], ['path tracing', 4], ['rendering', 3.5], ['shader', 3.5], ['triangle mesh', 4],
      ['geometry processing', 4], ['physically based simulation', 4], ['fluid simulation', 4], ['cloth simulation', 4],
      ['character animation', 4], ['brdf', 4], ['global illumination', 4], ['splines', 3], ['subdivision surface', 4],
      ['visual analytics', 4], ['data visualization', 4], ['interactive visualization', 4], ['virtual reality', 3.5],
      ['augmented reality', 3.5], ['mixed reality', 3.5], ['head-mounted display', 3.5], ['haptic', 3]
    ],
    templateHints: ['acmtog', 'siggraph', 'tvcg', 'egpubl']
  },
  {
    id: 'nlp_speech',
    label: 'NLP, LLMs & Speech',
    terms: [
      ['natural language processing', 4], ['large language model', 3.5], ['language model', 3], ['llm', 2.5],
      ['machine translation', 4], ['question answering', 3.5], ['summarization', 3], ['retrieval-augmented', 3.5],
      ['rag', 2], ['parsing', 2.5], ['dialogue', 3], ['conversational', 2.5], ['tokenization', 3],
      ['prompting', 2.5], ['instruction tuning', 3], ['hallucination', 3], ['multilingual', 3.5],
      ['corpus', 2.5], ['linguistic', 3.5], ['speech recognition', 4], ['asr', 3], ['text-to-speech', 4],
      ['tts', 2.5], ['spoken language', 3.5], ['speaker verification', 3.5], ['prosody', 3.5], ['phoneme', 3.5]
    ],
    templateHints: ['acl', 'emnlp', 'naacl', 'eacl', 'coling', 'tacl', 'interspeech', 'icassp']
  },
  {
    id: 'dm_ir_web',
    label: 'Data Mining, IR & Web',
    terms: [
      ['recommender system', 4.5], ['recommendation', 3], ['collaborative filtering', 4], ['click-through', 4],
      ['information retrieval', 4.5], ['dense retrieval', 3.5], ['learning to rank', 4], ['search engine', 3.5],
      ['web search', 3.5], ['graph mining', 3.5], ['anomaly detection', 3], ['time series forecasting', 3.5],
      ['social network', 3], ['web mining', 3.5], ['knowledge tracing', 3.5], ['user behavior', 2.5],
      ['cold-start', 3], ['sequential recommendation', 4], ['tabular data', 2.5], ['clustering', 2]
    ],
    templateHints: ['sigconf', 'kdd', 'www', 'sigir', 'wsdm', 'recsys', 'cikm', 'icdm']
  },
  {
    id: 'db_systems',
    label: 'Database Systems & Query Processing',
    terms: [
      ['database', 3.5], ['sql', 3.5], ['query optimizer', 4.5], ['query optimization', 4], ['query execution', 4],
      ['transaction processing', 4], ['concurrency control', 4], ['mvcc', 4], ['serializability', 4],
      ['b-tree', 4], ['b+tree', 4], ['lsm-tree', 4.5], ['learned index', 4], ['olap', 4], ['oltp', 4],
      ['data warehouse', 3.5], ['stream processing', 3.5], ['relational', 3], ['join algorithm', 4],
      ['columnar storage', 4], ['lakehouse', 3.5], ['vector database', 4], ['postgresql', 3], ['duckdb', 3]
    ],
    templateHints: ['vldb', 'sigmod', 'icde', 'tods']
  },
  {
    id: 'systems_os_net',
    label: 'Operating, Distributed & Networked Systems',
    terms: [
      ['operating system', 4], ['linux kernel', 4], ['kernel', 2.5], ['ebpf', 4], ['scheduler', 2.5],
      ['distributed system', 4], ['consensus', 3.5], ['raft', 3.5], ['paxos', 4], ['byzantine', 3],
      ['microservice', 3.5], ['serverless', 4], ['faas', 3.5], ['kubernetes', 3], ['datacenter', 3.5],
      ['rdma', 4], ['tcp', 3], ['congestion control', 4], ['programmable switch', 4], ['p4', 2.5],
      ['packet', 2.5], ['routing', 2.5], ['file system', 4], ['nvme', 3.5], ['ssd', 3], ['storage system', 3.5],
      ['tail latency', 4], ['p99', 3.5], ['throughput', 2.5], ['fault tolerance', 3], ['virtual machine', 3],
      ['container', 2.5], ['memory disaggregation', 4], ['cxl', 3.5], ['network telemetry', 3.5]
    ],
    templateHints: ['usenix', 'osdi', 'sosp', 'nsdi', 'sigcomm', 'eurosys', 'fast']
  },
  {
    id: 'systems_arch_eda',
    label: 'Computer Architecture, Hardware & EDA',
    terms: [
      ['microarchitecture', 4.5], ['cache coherence', 4], ['dram', 3.5], ['hbm', 3], ['risc-v', 4],
      ['branch predictor', 4], ['systolic array', 4], ['chiplet', 4], ['fpga', 3.5], ['asic', 3.5],
      ['hardware accelerator', 4], ['processing-in-memory', 4.5], ['pim', 3], ['cim', 3], ['verilog', 4],
      ['rtl', 3.5], ['logic synthesis', 4.5], ['placement and routing', 4.5], ['eda', 3.5], ['timing closure', 4],
      ['sram', 3.5], ['instruction set', 3.5], ['out-of-order', 3.5], ['speculative execution', 3.5], ['noc', 3]
    ],
    templateHints: ['isca', 'micro', 'hpca', 'asplos', 'dac', 'iccad', 'tcad']
  },
  {
    id: 'systems_mlsys',
    label: 'ML Systems & HPC',
    terms: [
      ['llm serving', 4.5], ['inference serving', 4], ['kv cache', 4], ['tensor parallelism', 4],
      ['pipeline parallelism', 4], ['cuda kernel', 4], ['triton kernel', 4], ['flashattention', 4],
      ['quantization', 3], ['distributed training', 4], ['allreduce', 4], ['gpu cluster', 3.5],
      ['ml compiler', 4], ['vllm', 3.5], ['hpc', 3.5], ['supercomputer', 3.5], ['mpi', 3.5],
      ['openmp', 3.5], ['sparse matrix', 3], ['spmm', 3.5], ['gemm', 3.5], ['roofline', 3.5]
    ],
    templateHints: ['mlsys', 'ppopp', 'sc', 'hpdc', 'ics', 'tpds']
  },
  {
    id: 'systems_mobile_rt',
    label: 'Mobile, Wireless, IoT & Real-Time Systems',
    terms: [
      ['wireless', 3.5], ['5g', 3], ['wifi', 3.5], ['wi-fi', 3.5], ['rf sensing', 4.5], ['mmwave', 4],
      ['millimeter wave', 4], ['iot', 3], ['edge device', 3], ['embedded system', 3.5], ['real-time scheduling', 4.5],
      ['wcet', 4.5], ['worst-case execution time', 4.5], ['cyber-physical', 4], ['mobile computing', 3.5],
      ['acoustic sensing', 4], ['backscatter', 4], ['sensor network', 3.5], ['energy harvesting', 3.5]
    ],
    templateHints: ['mobicom', 'mobisys', 'rtss', 'rtas', 'emsoft', 'sensys', 'tmc']
  },
  {
    id: 'se_software',
    label: 'Software Engineering',
    terms: [
      ['software engineering', 4.5], ['static analysis', 3.5], ['fuzzing', 3.5], ['unit testing', 4],
      ['test generation', 4], ['fault localization', 4.5], ['program repair', 4.5], ['automated program repair', 4.5],
      ['bug detection', 4], ['code review', 4], ['code generation', 3], ['pull request', 3.5],
      ['software repository', 4], ['mutation testing', 4.5], ['refactoring', 4], ['developer study', 4],
      ['threats to validity', 3.5], ['technical debt', 4], ['software maintenance', 4], ['debugging', 3],
      ['commit history', 3.5], ['github issues', 3]
    ],
    templateHints: ['icse', 'fse', 'ase', 'issta', 'tse', 'tosem', 'emse']
  },
  {
    id: 'pl_formal',
    label: 'Programming Languages & Formal Verification',
    terms: [
      ['programming language', 4.5], ['type system', 4.5], ['type checking', 4], ['compiler', 3.5],
      ['formal verification', 4.5], ['model checking', 4.5], ['smt solver', 4.5], ['sat solver', 4],
      ['abstract interpretation', 4.5], ['theorem prover', 4], ['coq', 3.5], ['lean 4', 3.5], ['isabelle', 3.5],
      ['operational semantics', 4.5], ['separation logic', 4.5], ['symbolic execution', 4], ['program synthesis', 4],
      ['soundness', 3], ['completeness', 2.5], ['lambda calculus', 4.5], ['garbage collection', 3.5], ['llvm', 3]
    ],
    templateHints: ['popl', 'pldi', 'oopsla', 'icfp', 'cav', 'pacmpl', 'toplas']
  },
  {
    id: 'security_privacy',
    label: 'Security & Privacy',
    terms: [
      ['vulnerability', 3.5], ['exploit', 3.5], ['malware', 4], ['intrusion detection', 4], ['threat model', 4],
      ['side-channel', 4.5], ['side channel', 4.5], ['enclave', 4], ['sgx', 4], ['memory safety', 4],
      ['binary analysis', 4], ['web security', 4], ['phishing', 4], ['differential privacy', 4],
      ['adversarial attack', 3.5], ['backdoor attack', 4], ['jailbreak', 3.5], ['sandboxing', 4],
      ['authentication', 3.5], ['zero-day', 4], ['attack surface', 4], ['adversary', 3], ['privacy-preserving', 3.5],
      ['membership inference', 4], ['watermarking', 3], ['forensics', 3.5]
    ],
    templateHints: ['sp', 'ccs', 'ndss', 'usenix', 'tifs', 'tdsc', 'popets', 'tops']
  },
  {
    id: 'crypto_theory',
    label: 'Cryptography',
    terms: [
      ['cryptography', 4.5], ['zero-knowledge', 4.5], ['zk-snark', 5], ['homomorphic encryption', 4.5],
      ['fhe', 4], ['multi-party computation', 4.5], ['mpc', 2.5], ['lattice-based', 4.5], ['post-quantum', 4.5],
      ['signature scheme', 4.5], ['commitment scheme', 4.5], ['oblivious transfer', 4.5], ['random oracle', 4.5],
      ['indistinguishability', 4], ['bilinear pairing', 4.5], ['ciphertext', 4], ['plaintext', 3.5],
      ['secret sharing', 4.5], ['cryptanalysis', 4.5]
    ],
    templateHints: ['crypto', 'eurocrypt', 'joc', 'lncs']
  },
  {
    id: 'theory_cs',
    label: 'Theoretical Computer Science & Information Theory',
    terms: [
      ['approximation algorithm', 4.5], ['np-hard', 4], ['np-complete', 4], ['complexity class', 4.5],
      ['pcp theorem', 5], ['circuit lower bound', 5], ['streaming algorithm', 4], ['sublinear', 3.5],
      ['graph algorithm', 4], ['dynamic algorithm', 4], ['communication complexity', 4.5],
      ['quantum complexity', 4.5], ['expander graph', 4.5], ['mechanism design', 4.5], ['auction', 3.5],
      ['nash equilibrium', 4], ['information theory', 4.5], ['channel capacity', 4.5], ['coding theory', 4.5],
      ['error-correcting code', 4.5], ['shannon', 3.5], ['xor game', 4.5], ['polynomial time', 3.5]
    ],
    templateHints: ['stoc', 'focs', 'soda', 'lics', 'jacm', 'sicomp', 'tit']
  },
  {
    id: 'hci_chi',
    label: 'Human-Computer Interaction & CS Education',
    terms: [
      ['human-computer interaction', 4.5], ['user study', 4], ['participants', 2.5], ['qualitative study', 4],
      ['thematic analysis', 4.5], ['usability', 4], ['accessibility', 4], ['screen reader', 4.5],
      ['assistive technology', 4], ['design probe', 4.5], ['wizard of oz', 4.5], ['collaborative work', 3.5],
      ['crowdsourcing', 3.5], ['eye tracking', 3.5], ['interface design', 3.5], ['interactive system', 3.5],
      ['chi', 2], ['cs education', 4.5], ['introductory programming', 4.5], ['pedagogy', 4], ['novice programmer', 4]
    ],
    templateHints: ['chi', 'uist', 'cscw', 'imwut', 'tochi', 'sigcse']
  },
  {
    id: 'robotics',
    label: 'Robotics & Autonomous Systems',
    terms: [
      ['robotics', 4.5], ['robot', 3], ['manipulation', 3.5], ['locomotion', 4], ['quadruped', 4.5],
      ['humanoid', 4], ['grasping', 4], ['trajectory optimization', 4], ['motion planning', 4.5],
      ['slam', 4], ['visual-inertial', 4.5], ['sim-to-real', 4.5], ['teleoperation', 4],
      ['imitation learning', 3.5], ['visuomotor', 4.5], ['dexterous', 4], ['autonomous driving', 3.5],
      ['kinematics', 4], ['control barrier', 4.5], ['end-effector', 4.5], ['physical hardware', 3]
    ],
    templateHints: ['rss', 'icra', 'iros', 'corl', 'tro', 'ijrr', 'ral']
  },
  {
    id: 'medai_bioinfo',
    label: 'Medical AI, Neuroengineering & Bioinformatics',
    terms: [
      ['medical imaging', 4.5], ['mri', 3.5], ['ct scan', 4], ['histopathology', 4.5], ['whole-slide', 4.5],
      ['ultrasound', 4], ['radiograph', 4], ['x-ray', 3.5], ['lesion', 4], ['tumor', 4], ['dice score', 4],
      ['patient-level', 4], ['clinical', 3], ['eeg', 4.5], ['electroencephalogram', 4.5], ['ecg', 4],
      ['brain-computer interface', 4.5], ['bci', 3.5], ['seizure', 4], ['neuroimaging', 4.5], ['fmri', 4],
      ['genomic', 4], ['protein folding', 4.5], ['single-cell', 4.5], ['rna-seq', 4.5], ['bioinformatics', 4.5],
      ['drug discovery', 4], ['radiology', 4], ['pathology', 3.5], ['diagnosis', 3], ['diagnostic', 3]
    ],
    templateHints: ['miccai', 'tmi', 'media', 'tbme', 'tnsre', 'jbhi', 'bioinformatics', 'ismb']
  },
  {
    id: 'life_med_cns',
    label: 'Life Sciences & Clinical Medicine',
    terms: [
      ['randomized controlled trial', 5], ['clinical trial', 4.5], ['placebo', 4.5], ['hazard ratio', 4.5],
      ['kaplan-meier', 4.5], ['cohort study', 4], ['biomarker', 4], ['in vivo', 4.5], ['in vitro', 4.5],
      ['transcriptomics', 4.5], ['crispr', 4.5], ['mortality', 4], ['morbidity', 4], ['prognosis', 3.5],
      ['synaptic', 4], ['cortical', 3.5], ['neuroscience', 4], ['cellular', 3.5], ['molecular', 3]
    ],
    templateHints: ['nature', 'science', 'cell', 'nejm', 'lancet']
  },
  {
    id: 'survey_archival',
    label: 'Comprehensive Survey & Review',
    terms: [
      ['comprehensive survey', 6], ['systematic review', 5], ['a survey of', 6], ['a survey on', 6],
      ['survey and taxonomy', 6], ['literature review', 4.5], ['prisma', 4], ['state-of-the-art survey', 6],
      ['comparative survey', 5], ['taxonomy of', 4], ['review of recent advances', 5]
    ],
    templateHints: ['csur']
  }
];

// Map venue domain slug -> primary & secondary topic clusters
const DOMAIN_TO_CLUSTERS = {
  'ai-ml': { primary: ['ml_empirical'], secondary: ['ai_general', 'ml_theory'] },
  'ai-ml-journal': { primary: ['ml_empirical'], secondary: ['ml_theory', 'ai_general'] },
  'ai-general': { primary: ['ai_general', 'ml_empirical'], secondary: ['nlp_speech', 'cv_vision'] },
  'ai-general-journal': { primary: ['ai_general', 'ml_empirical'], secondary: ['ml_theory'] },
  'ml-theory': { primary: ['ml_theory'], secondary: ['ml_empirical', 'theory_cs'] },
  'cv-vision': { primary: ['cv_vision'], secondary: ['ml_empirical', 'graphics_vis'] },
  'ai-cv-journal': { primary: ['cv_vision'], secondary: ['ml_empirical', 'graphics_vis'] },
  'cv-multimodal': { primary: ['cv_vision', 'nlp_speech'], secondary: ['ml_empirical'] },
  'cv-multimodal-journal': { primary: ['cv_vision', 'nlp_speech'], secondary: ['ml_empirical'] },
  'graphics-vis': { primary: ['graphics_vis'], secondary: ['cv_vision', 'hci_chi'] },
  'graphics-journal': { primary: ['graphics_vis'], secondary: ['cv_vision', 'hci_chi'] },
  'nlp-speech': { primary: ['nlp_speech'], secondary: ['ml_empirical'] },
  'nlp-journal': { primary: ['nlp_speech'], secondary: ['ml_empirical'] },
  'nlp-speech-journal': { primary: ['nlp_speech'], secondary: ['ml_empirical'] },
  'dm-ir-web': { primary: ['dm_ir_web'], secondary: ['ml_empirical', 'db_systems'] },
  'dm-ir-journal': { primary: ['dm_ir_web'], secondary: ['ml_empirical', 'nlp_speech'] },
  'dm-db-journal': { primary: ['dm_ir_web', 'db_systems'], secondary: ['ml_empirical'] },
  'db-systems': { primary: ['db_systems'], secondary: ['systems_os_net', 'dm_ir_web'] },
  'db-journal': { primary: ['db_systems'], secondary: ['systems_os_net', 'dm_ir_web'] },
  'theory-db': { primary: ['db_systems', 'theory_cs'], secondary: ['pl_formal'] },
  'systems-os': { primary: ['systems_os_net'], secondary: ['systems_mlsys', 'db_systems'] },
  'systems-net': { primary: ['systems_os_net'], secondary: ['systems_mobile_rt'] },
  'systems-net-journal': { primary: ['systems_os_net', 'systems_mobile_rt'], secondary: ['systems_mlsys'] },
  'systems-storage': { primary: ['systems_os_net', 'db_systems'], secondary: ['systems_arch_eda'] },
  'systems-arch': { primary: ['systems_arch_eda'], secondary: ['systems_os_net', 'systems_mlsys'] },
  'systems-arch-journal': { primary: ['systems_arch_eda'], secondary: ['systems_os_net', 'systems_mlsys'] },
  'systems-eda': { primary: ['systems_arch_eda'], secondary: ['pl_formal'] },
  'systems-eda-journal': { primary: ['systems_arch_eda'], secondary: ['pl_formal'] },
  'systems-hpc': { primary: ['systems_mlsys', 'systems_os_net'], secondary: ['systems_arch_eda'] },
  'systems-mlsys': { primary: ['systems_mlsys'], secondary: ['systems_os_net', 'ml_empirical'] },
  'systems-mobile': { primary: ['systems_mobile_rt'], secondary: ['systems_os_net'] },
  'systems-measurement': { primary: ['systems_os_net'], secondary: ['security_privacy', 'dm_ir_web'] },
  'systems-realtime': { primary: ['systems_mobile_rt'], secondary: ['systems_os_net', 'robotics'] },
  'systems-journal': { primary: ['systems_os_net', 'systems_mlsys'], secondary: ['systems_arch_eda'] },
  'se-software': { primary: ['se_software'], secondary: ['pl_formal', 'security_privacy'] },
  'se-journal': { primary: ['se_software'], secondary: ['pl_formal'] },
  'pl-formal': { primary: ['pl_formal'], secondary: ['se_software', 'theory_cs'] },
  'pl-journal': { primary: ['pl_formal'], secondary: ['se_software'] },
  'security-privacy': { primary: ['security_privacy'], secondary: ['systems_os_net', 'crypto_theory'] },
  'security-journal': { primary: ['security_privacy'], secondary: ['crypto_theory', 'systems_os_net'] },
  'crypto-theory': { primary: ['crypto_theory'], secondary: ['security_privacy', 'theory_cs'] },
  'crypto-journal': { primary: ['crypto_theory'], secondary: ['security_privacy', 'theory_cs'] },
  'theory-cs': { primary: ['theory_cs'], secondary: ['ml_theory', 'crypto_theory'] },
  'theory-econ': { primary: ['theory_cs'], secondary: ['ai_general', 'ml_theory'] },
  'theory-journal': { primary: ['theory_cs'], secondary: ['ml_theory', 'crypto_theory'] },
  'hci-chi': { primary: ['hci_chi'], secondary: ['graphics_vis', 'ai_general'] },
  'hci-journal': { primary: ['hci_chi'], secondary: ['graphics_vis'] },
  'hci-education': { primary: ['hci_chi'], secondary: ['se_software'] },
  'ai-hci-journal': { primary: ['hci_chi', 'ml_empirical'], secondary: ['nlp_speech', 'cv_vision'] },
  'robotics': { primary: ['robotics'], secondary: ['cv_vision', 'ml_empirical'] },
  'robotics-journal': { primary: ['robotics'], secondary: ['cv_vision', 'ml_empirical'] },
  'medai-imaging': { primary: ['medai_bioinfo', 'cv_vision'], secondary: ['ml_empirical'] },
  'medai-bioinfo': { primary: ['medai_bioinfo'], secondary: ['ml_empirical', 'life_med_cns'] },
  'medai-journal': { primary: ['medai_bioinfo'], secondary: ['cv_vision', 'life_med_cns'] },
  'medai-neuro-journal': { primary: ['medai_bioinfo'], secondary: ['robotics', 'life_med_cns'] },
  'medai-bioinfo-journal': { primary: ['medai_bioinfo'], secondary: ['ml_empirical', 'life_med_cns'] },
  'survey-general': { primary: ['survey_archival'], secondary: ['ml_empirical', 'systems_os_net'] },
  'cs-general': { primary: ['ml_empirical', 'systems_os_net', 'theory_cs'], secondary: ['cv_vision', 'nlp_speech', 'security_privacy'] },
  'life-med-cns': { primary: ['life_med_cns'], secondary: ['medai_bioinfo'] },
  'life-med-methods': { primary: ['life_med_cns', 'medai_bioinfo'], secondary: ['ml_empirical'] },
  'life-med-neuro': { primary: ['life_med_cns', 'medai_bioinfo'], secondary: ['ml_empirical'] },
  'life-med-clinical': { primary: ['life_med_cns'], secondary: ['medai_bioinfo'] }
};

const COMPILED_CLUSTERS = TOPIC_CLUSTERS.map((cluster) => ({
  ...cluster,
  compiledTerms: cluster.terms.map(([term, weight]) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { term, weight, re: new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'g') };
  })
}));

const LIGHTWEIGHT_BLINDING_CODES = new Set([
  'DOUBLE_BLIND_AUTHOR_LEAK',
  'DOUBLE_BLIND_GRANT_LEAK',
  'DOUBLE_BLIND_NON_ANON_URL',
  'DOUBLE_BLIND_FIRST_PERSON_SELF_CITE',
  'SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION'
]);

function countRegexHits(haystack, re) {
  if (!haystack) return 0;
  re.lastIndex = 0;
  const m = haystack.match(re);
  return m ? m.length : 0;
}

function inferFallbackTitle(rawSource, parsed) {
  if (parsed.title) return parsed.title;
  const lines = String(rawSource ?? '').replace(/\r\n/g, '\n').split('\n');
  for (const line of lines.slice(0, 25)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%') || trimmed.startsWith('\\')) continue;
    const md = trimmed.match(/^#{1,2}\s+(.+)$/);
    if (md) return md[1].trim().slice(0, 180);
    if (trimmed.length >= 12 && trimmed.length <= 160 && !trimmed.startsWith('http')) {
      return trimmed;
    }
  }
  return 'Untitled Manuscript';
}

function extractTopicProfile(rawSource, parsed) {
  const titleLower = inferFallbackTitle(rawSource, parsed).toLowerCase();
  const abstractLower = String(parsed.abstractText ?? '').toLowerCase();
  const secLower = parsed.sectionTitlesLower.join(' ');
  const bodyLower = String(parsed.plainMainText || rawSource || '').toLowerCase().slice(0, 60000);
  const pkgAndClass = [
    parsed.docClass?.name ?? '',
    ...(parsed.docClass?.options ?? []),
    ...(parsed.packageNames ?? [])
  ].join(' ').toLowerCase();

  const scores = {};
  const matchedSignals = {};

  for (const cluster of COMPILED_CLUSTERS) {
    let rawScore = 0;
    const signals = [];
    for (const { term, weight, re } of cluster.compiledTerms) {
      const tHits = countRegexHits(titleLower, re);
      const aHits = countRegexHits(abstractLower, re);
      const sHits = countRegexHits(secLower, re);
      const bHits = countRegexHits(bodyLower, re);
      const totalHits = tHits + aHits + sHits + bHits;
      if (totalHits > 0) {
        // Diminishing returns on body repetition so one boilerplate word cannot hijack classification
        const contrib = weight * (
          Math.min(tHits, 2) * 3.8 +
          Math.min(aHits, 3) * 2.0 +
          Math.min(sHits, 2) * 1.6 +
          Math.min(bHits, 6) * 0.65
        );
        rawScore += contrib;
        signals.push({ term, contrib });
      }
    }
    let hintBoost = 0;
    for (const hint of cluster.templateHints) {
      if (pkgAndClass.includes(hint)) hintBoost = Math.max(hintBoost, 4);
    }
    rawScore += hintBoost;
    signals.sort((a, b) => b.contrib - a.contrib);
    scores[cluster.id] = Number(rawScore.toFixed(2));
    matchedSignals[cluster.id] = signals.slice(0, 6).map((s) => s.term);
  }

  const rankedClusters = TOPIC_CLUSTERS
    .map((c) => ({ id: c.id, label: c.label, score: scores[c.id], signals: matchedSignals[c.id] }))
    .sort((a, b) => b.score - a.score);

  const maxScore = rankedClusters[0]?.score ?? 0;
  const normalized = {};
  for (const c of rankedClusters) {
    // Normalize relative to peak + absolute confidence floor so thin inputs do not inflate to 100%
    const absConfidence = Math.min(1, c.score / 18);
    const relStrength = maxScore > 0 ? (c.score / maxScore) : 0;
    normalized[c.id] = Number((relStrength * (0.45 + 0.55 * absConfidence)).toFixed(4));
  }

  const isSurvey = (scores.survey_archival >= 8) || /\bsurvey\b|\bsystematic\s+review\b|\btaxonomy\b/i.test(titleLower);
  const isArchivalLength = parsed.estimatedBodyPages >= 13.5 || parsed.bodyWords >= 9500 || isSurvey;

  return {
    title: inferFallbackTitle(rawSource, parsed),
    primaryCluster: rankedClusters[0],
    secondaryCluster: rankedClusters[1]?.score > 0 ? rankedClusters[1] : null,
    rankedClusters: rankedClusters.slice(0, 5),
    scores,
    normalized,
    matchedSignals,
    isSurvey,
    recommendedKind: isArchivalLength ? 'journal' : 'conference',
    pkgAndClass
  };
}

function scoreVenueDomain(venue, profile) {
  const mapping = DOMAIN_TO_CLUSTERS[venue.domain] ?? { primary: ['ml_empirical'], secondary: [] };
  let primaryBest = 0;
  let bestClusterId = mapping.primary[0] ?? 'ml_empirical';
  for (const cid of mapping.primary) {
    const val = profile.normalized[cid] ?? 0;
    if (val > primaryBest) {
      primaryBest = val;
      bestClusterId = cid;
    }
  }
  let secondaryBest = 0;
  for (const cid of mapping.secondary) {
    secondaryBest = Math.max(secondaryBest, profile.normalized[cid] ?? 0);
  }

  // Venue-specific lexical affinity boost (e.g. speech venues for speech papers, storage for FAST/TOS, EEG for TNSRE)
  const venueHintText = `${venue.id} ${venue.name} ${venue.full_name} ${(venue.aliases ?? []).join(' ')}`.toLowerCase();
  const titleAbs = `${profile.title} ${profile.rankedClusters.slice(0, 3).flatMap((c) => c.signals).join(' ')}`.toLowerCase();
  let specialtyAdjust = 0;
  if (/speech|interspeech|icassp|taslp/.test(venueHintText)) {
    const hasSpeech = /\bspeech\b|\basr\b|\btts\b|\baudio\b|\bspoken\b|\bprosody\b|\bspeaker\b/.test(titleAbs);
    specialtyAdjust += hasSpeech ? 6 : -10;
  }
  if (/storage|fast\b|\btos\b/.test(venueHintText) && /\bssd\b|\bnvme\b|\bfile system\b|\bstorage\b/.test(titleAbs)) {
    specialtyAdjust += 5;
  }
  if (/tnsre|rehabilitation|neural systems/.test(venueHintText)) {
    const hasBci = /\beeg\b|\bbci\b|\bbrain-computer\b|\bseizure\b|\brehabilitation\b|\bprosthetic\b/.test(titleAbs);
    specialtyAdjust += hasBci ? 7 : -9;
  }
  if (/miccai|ieee-tmi|\bmedia\b|medical image/.test(venueHintText)) {
    const hasMedImg = /\bmri\b|\bct scan\b|\bmedical imaging\b|\bhistopathology\b|\btumor\b|\blesion\b|\bradiology\b|\bsegmentation\b|\bultrasound\b/.test(titleAbs);
    specialtyAdjust += hasMedImg ? 7 : -4;
  }
  if (/ismb|recomb|bioinformatics/.test(venueHintText)) {
    const hasBioinfo = /\bgenomic\b|\bprotein\b|\brna-seq\b|\bsingle-cell\b|\bbioinformatics\b|\bsequencing\b|\bdna\b|\bdrug discovery\b/.test(titleAbs);
    specialtyAdjust += hasBioinfo ? 7 : -12;
  }
  if (/survey|csur/.test(venue.id) || venue.domain === 'survey-general') {
    specialtyAdjust += profile.isSurvey ? 12 : -22;
  }
  if (venue.domain === 'hci-education' && !/\beducation\b|\bpedagogy\b|\bcs1\b|\bnovice\b/.test(titleAbs)) {
    specialtyAdjust -= 14;
  }
  if (venue.domain === 'theory-econ' && !/\bmechanism design\b|\bauction\b|\bequilibrium\b|\bgame theory\b/.test(titleAbs)) {
    specialtyAdjust -= 10;
  }
  if (venue.pack === 'life-med' && (profile.scores.life_med_cns ?? 0) < 10 && (profile.scores.medai_bioinfo ?? 0) < 12) {
    specialtyAdjust -= 18;
  }
  if (profile.pkgAndClass.includes(venue.id) && venue.id.length >= 3) {
    specialtyAdjust += 4;
  }

  // Combine primary (75%) + secondary (25%) into 0..45 range
  const baseDomain = (primaryBest * 35) + (secondaryBest * 10) + specialtyAdjust;
  const domainScore = Math.max(0, Math.min(45, Math.round(baseDomain)));
  const topSignals = profile.matchedSignals[bestClusterId] ?? profile.primaryCluster?.signals ?? [];
  return { domainScore, bestClusterId, topSignals };
}

function scoreLengthAndFormat(venue, parsed, profile) {
  const hg = venue.hard_gates ?? {};
  const pages = parsed.estimatedBodyPages;
  const words = parsed.bodyWords;
  let score = 20;
  const reasons = [];
  const gaps = [];

  if (typeof hg.page_limit === 'number') {
    const policy = hg.page_count_policy ?? 'body_only';
    const measured = policy === 'all_inclusive'
      ? parsed.estimatedTotalPages
      : (policy === 'body_plus_appendix' ? parsed.estimatedBodyPlusAppendixPages : pages);
    const diff = measured - hg.page_limit;
    if (diff <= 0) {
      if (measured >= hg.page_limit * 0.45 || words < 600) {
        score = 24;
        reasons.push(`Fits ${venue.name}'s ${hg.page_limit}-page ${policy.replace(/_/g, ' ')} limit (est. ${measured}p).`);
      } else {
        score = 19;
        reasons.push(`Well under ${venue.name}'s ${hg.page_limit}-page limit (est. ${measured}p); room to expand experiments.`);
      }
    } else if (diff <= 2) {
      score = 15;
      gaps.push(`Trim ~${diff.toFixed(1)} page(s) to fit the ${hg.page_limit}-page limit.`);
    } else if (diff <= 5) {
      score = 9;
      gaps.push(`Over length by ~${diff.toFixed(1)} pages (${measured}p vs ${hg.page_limit}p cap).`);
    } else {
      score = 4;
      gaps.push(`Much longer than ${venue.name}'s ${hg.page_limit}-page cap (est. ${measured}p).`);
    }
  } else if (typeof hg.word_limit === 'number') {
    if (words <= hg.word_limit) {
      score = 23;
      reasons.push(`Within ${venue.name}'s ${hg.word_limit.toLocaleString()}-word limit (${words.toLocaleString()} words).`);
    } else {
      const over = words - hg.word_limit;
      score = over < 2000 ? 14 : 6;
      gaps.push(`Reduce by ~${over.toLocaleString()} words to meet the ${hg.word_limit.toLocaleString()}-word limit.`);
    }
  } else {
    // Unbounded journal or rolling venue
    if (venue.kind === 'journal') {
      if (profile.recommendedKind === 'journal') {
        score = 24;
        reasons.push(`Archival journal format fits full-length manuscript without tight conference page caps.`);
      } else {
        score = 19;
        reasons.push(`No hard page cap; ensure archival depth and full ablation completeness for journal review.`);
      }
    } else {
      score = 21;
    }
  }

  // Mild kind alignment nudge
  if (venue.kind === 'journal' && profile.recommendedKind === 'journal') score = Math.min(25, score + 1);
  if (venue.kind !== 'journal' && profile.recommendedKind === 'conference') score = Math.min(25, score + 1);

  return { lengthScore: Math.max(0, Math.min(25, score)), reasons, gaps };
}

function scorePrestige(venue) {
  let pts = 2;
  if (venue.tier === 'S') pts += 4;
  else if (venue.tier === 'A') pts += 2;
  if (venue.rankings?.ccf_2026 === 'A') pts += 2;
  if (venue.rankings?.csrankings) pts += 2;
  return Math.min(10, pts);
}

function labelForScore(score) {
  if (score >= 78) return 'Best Fit';
  if (score >= 62) return 'Strong Match';
  if (score >= 46) return 'Viable Fit';
  return 'Stretch / Pivot';
}

export function matchVenuesForManuscript(input, registry, options = {}) {
  let rawSource = '';
  let bibContent = options.bibContent ?? '';

  if (options.isFilePath) {
    const absPath = path.resolve(input);
    if (isRichOrArchiveFilePath(absPath)) {
      const ingested = ingestManuscriptPath(absPath);
      rawSource = ingested.manuscript;
      if (!bibContent && ingested.bibContent) bibContent = ingested.bibContent;
    } else {
      const dir = path.dirname(absPath);
      const flat = flattenLatexProject(absPath, options.projectRoot ?? dir);
      rawSource = flat.rawSource ?? flat.source;
      if (!bibContent) {
        const parsedTmp = analyzeLatexDocument(rawSource);
        for (const bf of parsedTmp.bibFiles) {
          if (isUnsafeTexIncludePath(bf)) continue;
          const cand = bf.endsWith('.bib') ? bf : `${bf}.bib`;
          for (const base of [flat.rootDir, dir]) {
            try {
              const relFromRoot = path.relative(flat.rootDir, path.resolve(base, cand));
              const fullBib = resolveContainedPath(flat.rootDir, relFromRoot);
              if (fs.existsSync(fullBib) && fs.statSync(fullBib).isFile()) {
                bibContent += '\n' + fs.readFileSync(fullBib, 'utf8');
                break;
              }
            } catch {
              // Skip unsafe or missing bibliography candidate
            }
          }
        }
      }
    }
  } else {
    rawSource = String(input ?? '');
  }

  const parsed = analyzeLatexDocument(rawSource);
  const profile = extractTopicProfile(rawSource, parsed);
  const kindFilter = String(options.kind ?? 'all').toLowerCase();

  let candidates = [...registry.venues.values()];
  if (kindFilter === 'conference') {
    candidates = candidates.filter((v) => v.kind === 'conference' || v.kind === 'rolling_system');
  } else if (kindFilter === 'journal') {
    candidates = candidates.filter((v) => v.kind === 'journal');
  }
  const topK = Math.max(1, Math.min(candidates.length || 1, Number(options.topK ?? 6) || 6));

  // Stage 1: Fast lexical + structural scoring across all 170 venues
  const preScored = candidates.map((venue) => {
    const { domainScore, bestClusterId, topSignals } = scoreVenueDomain(venue, profile);
    const { lengthScore, reasons, gaps } = scoreLengthAndFormat(venue, parsed, profile);
    const prestigeScore = scorePrestige(venue);
    const approxScore = domainScore + lengthScore + prestigeScore;
    return { venue, domainScore, lengthScore, prestigeScore, approxScore, bestClusterId, topSignals, reasons, gaps };
  });

  preScored.sort((a, b) => b.approxScore - a.approxScore || a.venue.id.localeCompare(b.venue.id));

  // Stage 2: Exact Tier-0 Preflight audit on the top shortlist (reusing precomputed parses so 1.5 MiB stays fast)
  const shortlist = preScored.slice(0, Math.min(preScored.length, Math.max(topK + 10, 18)));
  const precomputed = {
    parsed,
    statResult: runStatCheck(parsed.strippedSource),
    secretCheck: redactSecrets(rawSource),
    bibEntries: bibContent ? parseBibtex(bibContent) : []
  };
  const evaluated = shortlist.map((item) => {
    const tier0 = runTier0Preflight(rawSource, item.venue, { isFilePath: false, bibContent, _precomputed: precomputed });
    const blockers = tier0.summary.blockers;
    const warnings = tier0.summary.warnings;

    // Gate Survival Score (0..20): easily fixable draft-anonymization leaks weigh less than structural/scientific blockers
    let blockerPenalty = 0;
    for (const f of tier0.findings) {
      if (f.severity !== 'BLOCKER') continue;
      blockerPenalty += LIGHTWEIGHT_BLINDING_CODES.has(f.code) ? 1.0 : 4.5;
    }
    const gatePenalty = Math.min(16, blockerPenalty + Math.min(warnings, 6) * 0.75);
    const gateScore = Math.max(0, Math.round(20 - gatePenalty));
    const totalScore = Math.max(0, Math.min(100, item.domainScore + item.lengthScore + gateScore + item.prestigeScore));

    const reasons = [];
    const clusterObj = TOPIC_CLUSTERS.find((c) => c.id === item.bestClusterId);
    if (item.domainScore >= 26 && item.topSignals.length > 0) {
      reasons.push(`Strong topic fit for ${clusterObj?.label ?? item.venue.domain} (signals: ${item.topSignals.slice(0, 4).join(', ')}).`);
    } else if (item.domainScore >= 14) {
      reasons.push(`Relevant domain scope (${item.venue.domain}) for this manuscript.`);
    } else {
      reasons.push(`Broader cross-area option (${item.venue.domain}); frame contributions for this audience.`);
    }
    if (item.reasons.length > 0) reasons.push(item.reasons[0]);
    if (blockers === 0) {
      reasons.push(`Passes $0 Tier-0 desk-reject preflight with 0 blockers.`);
    } else if (item.venue.rankings?.ccf_2026 === 'A' || item.venue.rankings?.csrankings) {
      const badges = [
        item.venue.rankings?.ccf_2026 ? `CCF-${item.venue.rankings.ccf_2026}` : null,
        item.venue.rankings?.csrankings ? `CSRankings (${item.venue.rankings.csrankings})` : null
      ].filter(Boolean).join(' · ');
      if (badges) reasons.push(`Flagship standing: ${badges}.`);
    }

    // Deduplicated concrete gaps from Tier-0 blockers + warnings
    const gapSet = new Set();
    const gaps = [];
    for (const f of tier0.findings) {
      if (f.severity !== 'BLOCKER' && gaps.length >= 3) continue;
      if (gapSet.has(f.code)) continue;
      gapSet.add(f.code);
      gaps.push(summarizeGap(f));
      if (gaps.length >= 3) break;
    }
    if (gaps.length === 0 && item.gaps.length > 0) {
      gaps.push(...item.gaps.slice(0, 2));
    }

    return {
      venueId: item.venue.id,
      name: item.venue.name,
      full_name: item.venue.full_name,
      kind: item.venue.kind,
      domain: item.venue.domain,
      tier: item.venue.tier,
      edition_verified: item.venue.provenance?.edition_verified ?? '2026',
      rankings: item.venue.rankings,
      score: totalScore,
      fitLabel: labelForScore(totalScore),
      breakdown: {
        domain: item.domainScore,
        length: item.lengthScore,
        hardGates: gateScore,
        prestige: item.prestigeScore
      },
      blinding: item.venue.hard_gates?.blinding ?? 'double_blind',
      pageLimit: item.venue.hard_gates?.page_limit ?? null,
      wordLimit: item.venue.hard_gates?.word_limit ?? null,
      pagePolicy: item.venue.hard_gates?.page_count_policy ?? 'body_only',
      mandatorySections: item.venue.hard_gates?.mandatory_sections ?? [],
      tier0Verdict: tier0.verdict,
      tier0Blockers: blockers,
      tier0Warnings: warnings,
      reasons: reasons.slice(0, 3),
      gaps: gaps.slice(0, 3)
    };
  });

  evaluated.sort((a, b) => b.score - a.score || a.tier0Blockers - b.tier0Blockers || a.venueId.localeCompare(b.venueId));

  return {
    costUsd: 0,
    totalVenuesEvaluated: candidates.length,
    kindFilter,
    paperProfile: {
      title: profile.title,
      detectedArea: profile.primaryCluster?.score > 0 ? profile.primaryCluster.label : 'General Computer Science',
      detectedClusterId: profile.primaryCluster?.score > 0 ? profile.primaryCluster.id : 'cs_general',
      secondaryArea: profile.secondaryCluster?.score >= 6 ? profile.secondaryCluster.label : null,
      topSignals: (profile.primaryCluster?.signals ?? []).slice(0, 6),
      bodyWords: parsed.bodyWords,
      estimatedBodyPages: parsed.estimatedBodyPages,
      estimatedTotalPages: parsed.estimatedTotalPages,
      figureCount: parsed.figureCount,
      tableCount: parsed.tableCount,
      isSurvey: profile.isSurvey,
      recommendedKind: profile.recommendedKind
    },
    recommendations: evaluated.slice(0, topK)
  };
}

function summarizeGap(finding) {
  const code = String(finding.code ?? '');
  if (code.startsWith('MISSING_MANDATORY_')) {
    const sec = code.replace('MISSING_MANDATORY_', '').toLowerCase().replace(/_/g, ' ');
    return `Add mandatory "${sec}" section`;
  }
  if (code === 'DOUBLE_BLIND_AUTHOR_LEAK') return 'Anonymize authors & affiliations (double-blind)';
  if (code === 'DOUBLE_BLIND_GRANT_LEAK') return 'Remove funding/grant acknowledgments';
  if (code === 'DOUBLE_BLIND_NON_ANON_URL') return 'Replace non-anonymous code repo URL';
  if (code === 'EXTERNAL_LINKS_FORBIDDEN') return 'Remove external URLs during initial review';
  if (code === 'SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION') return 'Restore author names (single-blind venue)';
  if (code === 'PAGE_LIMIT_EXCEEDED') return finding.message.split(';')[1]?.trim() || 'Trim manuscript to meet page cap';
  if (code === 'WORD_LIMIT_EXCEEDED') return 'Trim word count to meet venue limit';
  if (code === 'FORBIDDEN_LATEX_PACKAGE') return finding.message;
  if (code === 'RESIDUAL_PLACEHOLDER') return 'Remove TODO/TBD placeholder text';
  if (code === 'LAYOUT_TAMPERING') return 'Remove aggressive negative \\vspace / spacing hacks';
  if (code === 'STATCHECK_DECISION_ERROR') return 'Fix statistical p-value calculation error';
  return finding.message.length > 92 ? `${finding.message.slice(0, 89)}...` : finding.message;
}

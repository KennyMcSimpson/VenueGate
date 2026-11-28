// Built-in pure-English realistic sample manuscripts for one-click Studio exploration.
// Every sample demonstrates real domain matching + Tier-0 + domain-calibrated panel feedback at $0.00.

export const STUDIO_SAMPLES = Object.freeze([
  {
    id: 'ml-diffusion',
    label: 'ML / Diffusion Draft',
    hint: 'Matches NeurIPS, ICLR, ICML',
    recommendedVenue: 'iclr',
    manuscript: `% venuegate:pages=8.5
\\documentclass{article}
\\usepackage{amsmath}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\title{\\Large{\\textbf{FlowBridge:}} Stabilizing Few-Step Diffusion Models via Representation Alignment}
\\author{Anonymous Authors}
\\begin{document}
\\begin{abstract}
Diffusion models and flow matching achieve strong sample quality on high-dimensional generative benchmarks, yet few-step distillation suffers from representation drift and out-of-distribution collapse. We introduce FlowBridge, a self-supervised representation alignment objective for pretraining and fine-tuning transformer diffusion backbones. Across ImageNet-256 and continuous control benchmarks, FlowBridge improves FID and generalization while preserving wall-clock sampling speed.
\\end{abstract}
\\section{Introduction}
Deep learning generative models rely on iterative denoising trajectories whose truncation degrades sample fidelity. Prior representation learning and contrastive learning approaches regularize intermediate transformer blocks, yet ignore trajectory curvature under few-step solvers.
\\section{Method}
We align intermediate transformer latent space features against an exponential moving average teacher using a bounded gradient descent schedule. We analyze convergence properties under Lipschitz score assumptions.
\\section{Experiments}
We evaluate FlowBridge on ImageNet-256, CIFAR-10, and synthetic scaling law suites against standard diffusion baselines \\cite{ho2020ddpm}. Our ablations vary step count, guidance scale, and LoRA fine-tuning rank across five random seeds.
\\section{Limitations}
Our current study focuses on 256x256 resolution; high-resolution video synthesis and large multimodal foundation model backbones remain future work.
\\bibliography{refs}
\\end{document}
`,
    bibContent: `@inproceedings{ho2020ddpm,
  title={Denoising Diffusion Probabilistic Models},
  author={Ho, Jonathan and Jain, Ajay and Abbeel, Pieter},
  booktitle={NeurIPS},
  year={2020}
}
`
  },
  {
    id: 'distributed-systems',
    label: 'Distributed Systems Draft',
    hint: 'Matches OSDI, SOSP, NSDI',
    recommendedVenue: 'osdi',
    manuscript: `% venuegate:pages=11.0
\\documentclass[10pt,twocolumn]{article}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\title{QuorumMesh: Elastic RDMA Consensus and Microservice Scheduling for Datacenter Storage}
\\author{Alex Morgan, Systems Research Lab}
\\begin{document}
\\begin{abstract}
Modern cloud computing datacenters run latency-critical microservices alongside replicated distributed storage systems over RDMA networks. We present QuorumMesh, a Linux kernel eBPF and Raft consensus scheduler that isolates nvme storage traffic from noisy neighbors. On synthetic microbenchmark only workloads we observe lower average latency only, with t(28) = 1.42, p < 0.01.
\\end{abstract}
\\section{Introduction}
Operating system schedulers struggle when consensus state machines share datacenter network queues with serverless containers. In our previous work \\cite{prior2025}, we studied single-node queue scheduling. Our prototype is hosted at https://github.com/example-lab/quorummesh.
This work was supported by Grant No. NSF-0000000.
\\section{Design}
QuorumMesh coordinates fault tolerance, packet congestion control, and file system write-ahead logs across Kubernetes nodes.
\\section{Evaluation}
We test QuorumMesh on a toy workload cluster measuring throughput and average latency only. TODO: insert real cluster failure-recovery plots.
\\bibliography{refs}
\\end{document}
`,
    bibContent: `@inproceedings{prior2025,
  title={Single-Node Queue Isolation},
  author={Morgan, Alex and others},
  booktitle={EuroSys},
  year={2025}
}
`
  },
  {
    id: 'medical-mri',
    label: 'Medical Imaging MRI Draft',
    hint: 'Matches MICCAI, IEEE TMI, MedIA',
    recommendedVenue: 'miccai',
    manuscript: `% venuegate:pages=8.0
\\documentclass{llncs}
\\usepackage{graphicx}
\\title{CrossSite-Seg: Multi-Center Brain Tumor MRI Segmentation Under Scanner Shift}
\\author{Anonymous Submission}
\\begin{document}
\\begin{abstract}
Automated medical imaging segmentation of brain tumor lesions in multi-parametric MRI is brittle under cross-hospital scanner shift. We evaluate a lightweight 3D convolutional-transformer hybrid for clinical neuroimaging diagnosis across three radiology cohorts, reporting Dice score and boundary Hausdorff distance.
\\end{abstract}
\\section{Introduction}
Reliable histopathology and MRI tumor delineation requires robust generalization across unseen clinical centers and imaging protocols.
\\section{Dataset and Preprocessing}
We collect 420 multi-center MRI volumes with IRB approval and informed consent. To enlarge the training set, we apply a random slice-level split across 2D axial slices before normalization.
\\section{Experiments}
We compare CrossSite-Seg against U-Net and standard medical segmentation baselines \\cite{ronneberger2015unet} on BraTS and internal diagnostic cohorts.
\\section{Conclusion}
CrossSite-Seg improves lesion Dice score across clinical scanners while maintaining low inference latency.
\\bibliography{refs}
\\end{document}
`,
    bibContent: `@inproceedings{ronneberger2015unet,
  title={U-Net: Convolutional Networks for Biomedical Image Segmentation},
  author={Ronneberger, Olaf and Fischer, Philipp and Brox, Thomas},
  booktitle={MICCAI},
  year={2015}
}
`
  },
  {
    id: 'systems-security',
    label: 'Systems Security Draft',
    hint: 'Matches IEEE S&P, USENIX Sec, CCS',
    recommendedVenue: 'ieee-sp',
    manuscript: `% venuegate:pages=12.5
\\documentclass[conference]{IEEEtran}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\title{EnclaveShield: Hardening Binary Analysis and Side-Channel Defenses Against Memory Corruption}
\\author{Anonymous Authors}
\\begin{document}
\\begin{abstract}
Memory safety vulnerabilities and microarchitectural side-channel exploits threaten cloud enclaves and SGX sandboxing runtimes. We design EnclaveShield, an automated binary analysis and adversarial defense runtime that mitigates zero-day exploit chains with modest runtime overhead.
\\end{abstract}
\\section{Introduction}
Modern attack surfaces combine web security bugs, binary memory corruption, and cache side-channel leakage. We introduce an instrumentation pass that isolates sensitive authentication keys inside protected sandboxes.
\\section{System Design}
EnclaveShield combines static binary analysis with runtime shadow-stack enforcement to detect control-flow hijacking and malware payload injection \\cite{sec2024prior}.
\\section{Evaluation}
We evaluate our adversarial defense on 18 real-world CVE benchmarks using static exploit payloads and measure throughput overhead on SPEC binaries.
\\section{Conclusion}
EnclaveShield blocks practical memory-corruption exploits while keeping overhead below 6 percent.
\\bibliography{refs}
\\end{document}
`,
    bibContent: `@inproceedings{sec2024prior,
  title={Modern Binary Sandboxing in Cloud Enclaves},
  author={Smith, Jordan and Lee, Taylor},
  booktitle={IEEE Symposium on Security and Privacy},
  year={2024}
}
`
  }
]);

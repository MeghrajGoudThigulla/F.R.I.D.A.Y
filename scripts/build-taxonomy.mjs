#!/usr/bin/env node
// F.R.I.D.A.Y - Build-Time Taxonomy Shard Generator (O*NET 31.0 / ESCO v1.2.1 Seed Shards)
// Emits 7 lightweight lazy-loadable JSON shards + SHA-256 manifest under public/taxonomy/v2026.2/.
// Run: node scripts/build-taxonomy.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const VERSION = 'v2026.2';
const OUT_DIR = resolve(process.cwd(), 'public', 'taxonomy', VERSION);

const SHARDS = {
  software_data: {
    occupations: [
      'Software Developer',
      'Full-Stack Engineer',
      'Backend Engineer',
      'Frontend Engineer',
      'Site Reliability Engineer',
      'DevOps Engineer',
      'Data Engineer',
      'Machine Learning Engineer',
      'QA Automation Engineer',
      'Cloud Architect',
    ],
    skills: [
      'react', 'typescript', 'javascript', 'node.js', 'python', 'sql', 'docker', 'kubernetes',
      'aws', 'gcp', 'azure', 'git', 'ci/cd', 'graphql', 'rest api', 'grpc', 'microservices',
      'postgresql', 'redis', 'mongodb', 'linux', 'golang', 'rust', 'c++', 'java', 'spring boot',
      'terraform', 'agile', 'system design', 'distributed systems', 'observability', 'playwright',
      'vitest', 'next.js', 'tailwind css',
    ],
    aliases: {
      react: ['reactjs', 'react.js', 'react 18', 'react 19', 'react native'],
      typescript: ['ts', 'typescript 5', 'strict typescript'],
      javascript: ['js', 'es6', 'ecmascript'],
      'node.js': ['nodejs', 'node', 'express', 'nest.js', 'nestjs'],
      python: ['python3', 'py', 'django', 'fastapi', 'flask'],
      sql: ['postgresql', 'postgres', 'mysql', 'sqlite', 'rdbms'],
      docker: ['containerization', 'containers', 'docker compose'],
      kubernetes: ['k8s', 'helm', 'eks', 'gke'],
      aws: ['amazon web services', 'ec2', 's3', 'lambda'],
      git: ['github', 'gitlab', 'git version control'],
      'ci/cd': ['github actions', 'jenkins', 'gitlab ci'],
      'c++': ['cpp', 'c++17', 'c++20'],
    },
  },
  healthcare: {
    occupations: [
      'Registered Nurse (RN)',
      'ICU / Critical Care Nurse',
      'Licensed Practical Nurse (LPN)',
      'Nurse Practitioner (NP)',
      'Certified Nursing Assistant (CNA)',
      'Emergency Medical Technician (EMT)',
      'Pharmacist (PharmD)',
      'Medical-Surgical Nurse',
    ],
    skills: [
      'triage', 'patient assessment', 'vital signs', 'iv therapy', 'phlebotomy',
      'medication administration', 'epic emr', 'cerner', 'telemetry', 'wound care',
      'infection control', 'hipaa', 'bls', 'acls', 'pals', 'ccrn', 'icu',
      'emergency room', 'medical-surgical', 'palliative care', 'ventilator management',
      'ehr charting', 'discharge planning', 'clinical documentation', 'enlc',
    ],
    aliases: {
      bls: ['basic life support', 'aha bls', 'cpr bls'],
      acls: ['advanced cardiovascular life support', 'aha acls'],
      pals: ['pediatric advanced life support'],
      enlc: ['compact rn', 'compact nursing license', 'enhanced nurse licensure compact'],
      'epic emr': ['epic systems', 'epic', 'epic charting'],
      cerner: ['cerner millennium', 'cerner ehr'],
      telemetry: ['telemetry monitoring', 'cardiac telemetry', 'ekg interpretation'],
    },
  },
  skilled_trades: {
    occupations: [
      'Journeyman Electrician',
      'HVAC Service Technician',
      'MIG/TIG Welder',
      'CDL Class A Driver',
      'CNC Machinist',
      'Industrial Maintenance Mechanic',
      'Plumber / Pipefitter',
    ],
    skills: [
      'blueprint reading', 'electrical wiring', 'conduit bending', 'hvac maintenance',
      'refrigerant recovery', 'preventative maintenance', 'plc programming', 'cnc machining',
      'mig welding', 'tig welding', 'smaw', 'osha-10', 'osha-30', 'epa 608',
      'cdl class a', 'cdl class b', 'forklift operation', 'hydraulics', 'pneumatics',
      'lockout/tagout', 'rigging', 'troubleshooting', 'hand tools', 'multimeter',
      'nec code', 'brazing',
    ],
    aliases: {
      'osha-10': ['osha 10', 'osha 10-hour'],
      'osha-30': ['osha 30', 'osha 30-hour'],
      'epa 608': ['epa universal', 'epa type ii', 'epa section 608'],
      'cdl class a': ['commercial drivers license class a', 'class a cdl'],
      'cdl class b': ['class b cdl'],
      'mig welding': ['gmaw', 'mig welder'],
      'plc programming': ['programmable logic controller', 'allen bradley', 'siemens s7'],
    },
  },
  education_public: {
    occupations: [
      'K-12 Classroom Teacher',
      'Special Education Teacher',
      'Federal Program Analyst',
      'Policy Analyst',
      'University Lecturer',
      'Grant Coordinator',
      'Public Health Administrator',
    ],
    skills: [
      'curriculum development', 'lesson planning', 'classroom management', 'iep',
      'differentiated instruction', 'student assessment', 'pedagogy', 'stem',
      'educational technology', 'title i', 'accreditation', 'grant writing',
      'peer review', 'academic advising', 'faculty governance', 'special education',
      'state standards', 'policy analysis', 'federal compliance', 'usajobs ksa', 'ctet', 'praxis',
    ],
    aliases: {
      iep: ['individualized education program'],
      'federal compliance': ['title 5', 'opm compliance'],
    },
  },
  finance_legal: {
    occupations: [
      'Certified Public Accountant (CPA)',
      'Chartered Accountant (CA)',
      'Financial Analyst',
      'Internal Auditor',
      'Compliance Officer',
      'Paralegal',
      'Corporate Counsel',
    ],
    skills: [
      'financial modeling', 'gaap', 'ifrs', 'financial analysis', 'auditing',
      'accounts payable', 'accounts receivable', 'tax compliance', 'sec reporting',
      'sarbanes-oxley', 'internal controls', 'general ledger', 'quickbooks',
      'sap erp', 'oracle netsuite', 'variance analysis', 'contract review',
      'due diligence', 'risk assessment', 'cpa', 'cfa', 'chartered accountant', 'gst compliance',
    ],
    aliases: {
      'chartered accountant': ['ca', 'icai'],
      'sarbanes-oxley': ['sox', 'sox compliance'],
      'oracle netsuite': ['netsuite'],
    },
  },
  retail_hospitality: {
    occupations: [
      'Store Manager',
      'Restaurant Shift Lead',
      'Executive Chef',
      'Hotel Front Desk Supervisor',
      'Account Executive',
      'Customer Support Specialist',
    ],
    skills: [
      'inventory management', 'pos systems', 'cash handling', 'guest service',
      'merchandising', 'shift scheduling', 'servsafe', 'food safety', 'food preparation',
      'banquet service', 'upselling', 'store operations', 'loss prevention',
      'customer retention', 'conflict resolution', 'table service', 'haccp', 'fssai',
    ],
    aliases: {
      'pos systems': ['toast pos', 'square pos', 'shopify pos'],
      servsafe: ['servsafe food manager', 'servsafe handler'],
    },
  },
  creative_marketing: {
    occupations: [
      'Product Designer (UI/UX)',
      'Graphic Designer',
      'Content Copywriter',
      'Growth Marketer',
      'Performance Marketing Specialist',
      'Video Editor / Motion Designer',
    ],
    skills: [
      'figma', 'adobe photoshop', 'adobe illustrator', 'adobe indesign',
      'adobe premiere pro', 'after effects', 'copywriting', 'seo', 'content strategy',
      'brand guidelines', 'ui design', 'ux research', 'wireframing', 'roas',
      'google analytics', 'email marketing', 'social media management', 'storyboarding',
      'typography', 'conversion rate optimization',
    ],
    aliases: {
      'google analytics': ['ga4'],
      'conversion rate optimization': ['cro'],
      seo: ['search engine optimization'],
    },
  },
};

mkdirSync(OUT_DIR, { recursive: true });

const manifest = {
  version: VERSION,
  generatedAt: '2026-12-29T00:00:00Z',
  attribution:
    'Incorporates O*NET 31.0 taxonomy concepts (USDOL/ETA, CC BY 4.0) and European Commission ESCO v1.2.1 classification structure.',
  shards: {},
};

for (const [cluster, data] of Object.entries(SHARDS)) {
  const payload = JSON.stringify(
    {
      version: VERSION,
      cluster,
      sources: ['O*NET 31.0 (CC BY 4.0)', 'ESCO v1.2.1'],
      ...data,
    },
    null,
    2
  );
  const sha256 = createHash('sha256').update(payload).digest('hex');
  writeFileSync(resolve(OUT_DIR, `${cluster}.json`), `${payload}\n`, 'utf-8');
  manifest.shards[cluster] = {
    path: `/taxonomy/${VERSION}/${cluster}.json`,
    sha256,
    skillCount: data.skills.length,
    occupationCount: data.occupations.length,
  };
}

writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
console.log(`Generated ${Object.keys(SHARDS).length} taxonomy shards under ${OUT_DIR}`);

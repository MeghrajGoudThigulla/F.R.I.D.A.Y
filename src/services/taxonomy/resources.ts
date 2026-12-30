// F.R.I.D.A.Y - Curated Free Verified Learning Resources per Career Cluster
// Replaces generic Google search links in gapRecommendations with trusted primary sources.
import type { CareerClusterId } from '../../types';

export interface CuratedResource {
  name: string;
  url: string;
  region?: 'GLOBAL' | 'US' | 'IN';
}

export const CLUSTER_DEFAULT_RESOURCES: Record<CareerClusterId, CuratedResource[]> = {
  software_data: [
    { name: 'roadmap.sh — Developer Roadmaps', url: 'https://roadmap.sh', region: 'GLOBAL' },
    { name: 'freeCodeCamp Curriculum', url: 'https://www.freecodecamp.org/learn', region: 'GLOBAL' },
    { name: 'MDN Web Docs', url: 'https://developer.mozilla.org', region: 'GLOBAL' },
    { name: 'NPTEL / SWAYAM (India Free CS Courses)', url: 'https://swayam.gov.in', region: 'IN' },
  ],
  healthcare: [
    { name: 'AHA CPR & First Aid Guidelines', url: 'https://cpr.heart.org', region: 'US' },
    { name: 'CDC Training & Continuing Education', url: 'https://www.cdc.gov/training', region: 'US' },
    { name: 'WHO OpenWHO Clinical Courses', url: 'https://openwho.org', region: 'GLOBAL' },
    { name: 'MoHFW / NPTEL Allied Health (India)', url: 'https://swayam.gov.in', region: 'IN' },
  ],
  skilled_trades: [
    { name: 'OSHA Training & Outreach Guides', url: 'https://www.osha.gov/training', region: 'US' },
    { name: 'EPA Section 608 Technician Certification Guide', url: 'https://www.epa.gov/section608', region: 'US' },
    { name: 'FMCSA CDL Requirements', url: 'https://www.fmcsa.dot.gov/registration/commercial-drivers-license', region: 'US' },
    { name: 'Skill India Digital Hub', url: 'https://www.skillindiadigital.gov.in', region: 'IN' },
  ],
  education_public: [
    { name: 'USAJobs Federal Resume & Help Center', url: 'https://help.usajobs.gov', region: 'US' },
    { name: 'FEMA Independent Study (Free)', url: 'https://training.fema.gov/is', region: 'US' },
    { name: 'NPTEL / SWAYAM Education Programs (India)', url: 'https://swayam.gov.in', region: 'IN' },
  ],
  finance_legal: [
    { name: 'IFRS Foundation Standards & Summaries', url: 'https://www.ifrs.org', region: 'GLOBAL' },
    { name: 'SEC Investor.gov Educational Guides', url: 'https://www.investor.gov', region: 'US' },
    { name: 'ICAI Free Study Material (India)', url: 'https://www.icai.org', region: 'IN' },
  ],
  retail_hospitality: [
    { name: 'FDA Food Safety & Retail Training', url: 'https://www.fda.gov/food/retail-food-protection', region: 'US' },
    { name: 'FSSAI FoSTaC Food Safety (India)', url: 'https://fostac.fssai.gov.in', region: 'IN' },
    { name: 'Skill India Hospitality Tracks', url: 'https://www.skillindiadigital.gov.in', region: 'IN' },
  ],
  creative_marketing: [
    { name: 'Google Skillshop (Analytics & Ads)', url: 'https://skillshop.withgoogle.com', region: 'GLOBAL' },
    { name: 'Figma Learn (Free Design Courses)', url: 'https://help.figma.com/hc/en-us/sections/14394916960279-Learn-design', region: 'GLOBAL' },
    { name: 'MDN Accessibility & Web Design', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility', region: 'GLOBAL' },
  ],
};

const SKILL_SPECIFIC_RESOURCES: Record<string, CuratedResource> = {
  typescript: { name: 'TypeScript Handbook (Official)', url: 'https://www.typescriptlang.org/docs/handbook/intro.html', region: 'GLOBAL' },
  react: { name: 'React Official Learn Guide', url: 'https://react.dev/learn', region: 'GLOBAL' },
  'node.js': { name: 'Node.js Official Learn Portal', url: 'https://nodejs.org/en/learn', region: 'GLOBAL' },
  kubernetes: { name: 'Kubernetes Interactive Tutorials', url: 'https://kubernetes.io/docs/tutorials/', region: 'GLOBAL' },
  docker: { name: 'Docker Official Get Started', url: 'https://docs.docker.com/get-started/', region: 'GLOBAL' },
  sql: { name: 'PostgreSQL Official Tutorial', url: 'https://www.postgresql.org/docs/current/tutorial.html', region: 'GLOBAL' },
  postgresql: { name: 'PostgreSQL Official Tutorial', url: 'https://www.postgresql.org/docs/current/tutorial.html', region: 'GLOBAL' },
  aws: { name: 'AWS Skill Builder (Free Tier)', url: 'https://skillbuilder.aws', region: 'GLOBAL' },
  python: { name: 'Python Official Tutorial', url: 'https://docs.python.org/3/tutorial/', region: 'GLOBAL' },
  golang: { name: 'A Tour of Go', url: 'https://go.dev/tour/', region: 'GLOBAL' },
  rust: { name: 'The Rust Programming Language Book', url: 'https://doc.rust-lang.org/book/', region: 'GLOBAL' },
  'c++': { name: 'cppreference Language Guide', url: 'https://en.cppreference.com', region: 'GLOBAL' },
  'ci/cd': { name: 'GitHub Actions Quickstart', url: 'https://docs.github.com/en/actions/quickstart', region: 'GLOBAL' },
  terraform: { name: 'HashiCorp Developer — Terraform', url: 'https://developer.hashicorp.com/terraform/tutorials', region: 'GLOBAL' },
  bls: { name: 'AHA Basic Life Support Overview', url: 'https://cpr.heart.org/en/cpr-courses-and-kits/healthcare-professional/basic-life-support-bls-training', region: 'US' },
  acls: { name: 'AHA ACLS Training Overview', url: 'https://cpr.heart.org/en/cpr-courses-and-kits/healthcare-professional/acls', region: 'US' },
  'osha-10': { name: 'OSHA Outreach Training (10-Hour)', url: 'https://www.osha.gov/training/outreach', region: 'US' },
  'osha-30': { name: 'OSHA Outreach Training (30-Hour)', url: 'https://www.osha.gov/training/outreach', region: 'US' },
  'epa 608': { name: 'EPA Section 608 Certification Info', url: 'https://www.epa.gov/section608', region: 'US' },
  'cdl class a': { name: 'FMCSA CDL Class A Guide', url: 'https://www.fmcsa.dot.gov/registration/commercial-drivers-license', region: 'US' },
  figma: { name: 'Figma Learn (Free)', url: 'https://help.figma.com/hc/en-us/sections/14394916960279-Learn-design', region: 'GLOBAL' },
  seo: { name: 'Google Search Central SEO Starter Guide', url: 'https://developers.google.com/search/docs/fundamentals/seo-starter-guide', region: 'GLOBAL' },
};

export function getCuratedResourceForSkill(skill: string, cluster: CareerClusterId): CuratedResource {
  const key = skill.trim().toLowerCase();
  if (SKILL_SPECIFIC_RESOURCES[key]) {
    return SKILL_SPECIFIC_RESOURCES[key];
  }
  const clusterList = CLUSTER_DEFAULT_RESOURCES[cluster] || CLUSTER_DEFAULT_RESOURCES.software_data;
  return clusterList[0];
}

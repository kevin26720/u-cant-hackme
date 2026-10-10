import {
  IconDeviceDesktopAnalytics, IconWorld, IconLock, IconFileSearch, IconCpu,
  IconTerminal2, IconNetwork, IconCloud, IconPackage, IconMessageReport,
  IconSkull, IconDatabase, IconCode, IconKey, IconUpload, IconServer,
  IconBox, IconBug, IconRotate, IconBinary, IconVectorSpline, IconUserShield,
  IconGitBranch, IconDownload, IconShieldLock, IconFingerprint, IconWaveSine,
  IconClockHour4, IconEyeOff, IconDeviceSdCard, IconRadar2,
  type Icon,
} from '@tabler/icons-react';
import type { LabTemplate } from '@/lib/types';

export const CATEGORY_LABEL: Record<string, string> = {
  forensics: 'FORENSE',
  forensic: 'FORENSE',
  web: 'WEB',
  crypto: 'CRIPTO',
  'prompt-injection': 'INJECTION',
  osint: 'OSINT',
  linux: 'LINUX',
  network: 'RED',
  cloud: 'CLOUD',
  pwn: 'PWN',
  reversing: 'REVERSING',
  misc: 'MISC',
};

export const labelFor = (category: string) =>
  CATEGORY_LABEL[category.toLowerCase()] ?? category.toUpperCase();

/**
 * Per-challenge iconography. A repeated category glyph makes every node look
 * interchangeable; matching the icon to what the challenge actually is is what
 * sells the tree. Matched on name keywords, then category, then a fallback.
 */
const NAME_ICONS: Array<[RegExp, Icon]> = [
  [/memoria|memory|volatil|ram/i, IconDeviceSdCard],
  [/pcap|captura|sniff|traffic|tr[aá]fico/i, IconRadar2],
  [/disco|disk|carving|partici[oó]n/i, IconDatabase],
  [/timeline|ntfs|cronolog|registro/i, IconClockHour4],
  [/estegano|stego|oculto|hidden/i, IconEyeOff],
  [/rootkit|malware|troyano|backdoor/i, IconSkull],
  [/huella|footprint|osint|recon/i, IconFingerprint],
  [/sqli|sql|base de datos/i, IconDatabase],
  [/xss|script|dom/i, IconCode],
  [/jwt|token|sesi[oó]n|auth/i, IconKey],
  [/upload|subida|fichero|archivo/i, IconUpload],
  [/ssrf|servidor|metadata|server/i, IconServer],
  [/deserial|pickle|gadget/i, IconBox],
  [/zero-day|0day|cadena|exploit|rce/i, IconBug],
  [/idor|permiso|acceso|privilegi/i, IconShieldLock],
  [/c[eé]sar|rot|rotad/i, IconRotate],
  [/xor|binario|bits/i, IconBinary],
  [/rsa|m[oó]dulo|primo/i, IconKey],
  [/aes|ecb|cbc|bloque/i, IconLock],
  [/curva|el[ií]ptica|ecc/i, IconVectorSpline],
  [/prompt|fuga|leak/i, IconMessageReport],
  [/rol|role|jailbreak|salto/i, IconUserShield],
  [/indirect|encaden/i, IconGitBranch],
  [/exfil|extracci[oó]n|robo/i, IconDownload],
  [/red|network|puerto|scan/i, IconWaveSine],
];

const CATEGORY_ICON: Record<string, Icon> = {
  osint: IconDeviceDesktopAnalytics,
  web: IconWorld,
  crypto: IconLock,
  forensics: IconFileSearch,
  forensic: IconFileSearch,
  reversing: IconCpu,
  pwn: IconTerminal2,
  network: IconNetwork,
  cloud: IconCloud,
  linux: IconTerminal2,
  'prompt-injection': IconMessageReport,
  misc: IconPackage,
};

export function iconForNode(template: LabTemplate): Icon {
  const hit = NAME_ICONS.find(([re]) => re.test(template.name));
  if (hit) return hit[1];
  return CATEGORY_ICON[(template.category ?? '').toLowerCase()] ?? IconPackage;
}

export const BOSS_ICON = IconSkull;

export type NodeSize = 'sm' | 'md' | 'lg';

/** Payload React Flow carries on each node. */
export interface ChallengeNodeData extends Record<string, unknown> {
  template: LabTemplate;
  solved: number;
  total: number;
  locked: boolean;
  complete: boolean;
  started: boolean;
  isBoss: boolean;
  size: NodeSize;
  selected: boolean;
  /** position in the tree, used to stagger the entrance animation */
  index: number;
}

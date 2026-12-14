// The shape of one lead's BeeBird record (beebird_leads.record). The same
// document the agency website kept, so phase 3 can copy records across as-is.

export type Stage =
  | 'researching'
  | 'review'
  | 'approved'
  | 'running'
  | 'finished'
  | 'replied'
  | 'stopped'
  | 'error';

export interface EmailCheck {
  email: string;
  status: string;
  verdict: 'ok' | 'risky' | 'unknown' | 'bad';
  text: string;
  at: number;
}

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
}

export interface Step {
  n: number;
  day: number;
  subject: string;
  body: string;
  status: 'draft' | 'approved' | 'sent' | 'skipped' | 'failed';
  attachments?: Attachment[];
  editedBy?: string;
  sentAt?: number;
  conversationId?: string;
  internetMessageId?: string;
  error?: string;
  tries?: number;
}

export interface Pitch {
  slug?: string;
  headline?: string;
  intro?: string;
  ideas?: { title: string; body: string }[];
  proof?: string;
  closing?: string;
  published?: boolean;
  views?: number;
  lastViewAt?: number;
  viewLog?: number[];
  alertedAt?: number;
}

export interface Reply {
  id: string;
  at: number;
  from: string;
  fromName: string;
  subject: string;
  preview: string;
  webLink: string;
  kind: string;
  summary: string;
  handled: boolean;
  handledBy?: string;
}

export interface BeeRecord {
  key: string;
  company: string;
  stage: Stage;
  owner: string;
  ownerName?: string;
  assignedBy?: string;
  assignedAt?: number;
  approvedBy?: string;
  approvedAt?: number;
  error?: string;
  waiting?: string;
  contact?: {
    name: string;
    title: string;
    email: string;
    check: EmailCheck | null;
  };
  brief?: {
    whyNow: string;
    decisionMaker: string;
    fit: string;
    offer: string;
    angle: string;
    risks: string;
    questions: string[];
    at: number;
    model: string;
  };
  steps?: Step[];
  pitch?: Pitch;
  reply?: Reply | null;
  seenReplies?: string[];
  conversationId?: string;
  lastSentAt?: number;
  playbookReady?: boolean;
  log?: { at: number; by: string; what: string }[];
  updatedAt?: number;
}

/** Who is acting: a signed-in staff member, or BeeBird itself */
export interface Actor {
  email: string;
  name: string;
  profileId?: string;
}

import type {
  CampaignStatus,
  ChannelStatus,
  CreativeFormat,
  CreativeStatus,
  Objective,
  Platform,
  TaskStatus,
} from './model';

export interface Campaign {
  id: string;
  account_id: string;
  name: string;
  client_name: string | null;
  contact_id: string | null;
  deal_id: string | null;
  department_id: string | null;
  owner_id: string | null;
  status: CampaignStatus;
  brief: string | null;
  start_date: string | null;
  launch_date: string | null;
  end_date: string | null;
  budget: number | string | null;
  currency: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignTask {
  id: string;
  account_id: string;
  campaign_id: string;
  title: string;
  notes: string | null;
  department_id: string | null;
  assignee_id: string | null;
  due_date: string | null;
  status: TaskStatus;
  completed_at: string | null;
  created_at: string;
}

export interface ChannelResult {
  id: string;
  account_id: string;
  channel_id: string;
  period_start: string;
  period_end: string;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
  leads: number | null;
  quality_leads: number | null;
  conversions: number | null;
  spend: number | string | null;
  notes: string | null;
  entered_by: string | null;
  created_at: string;
}

export interface CampaignChannel {
  id: string;
  account_id: string;
  campaign_id: string;
  platform: Platform;
  label: string | null;
  objective: Objective | null;
  owner_id: string | null;
  status: ChannelStatus;
  start_date: string | null;
  end_date: string | null;
  budget: number | string | null;
  created_at: string;
  channel_results?: ChannelResult[];
}

export interface CampaignCreative {
  id: string;
  account_id: string;
  campaign_id: string;
  title: string;
  requirements: string | null;
  format: CreativeFormat;
  platform: string | null;
  sizes: string[];
  copy_text: string | null;
  assignee_id: string | null;
  due_date: string | null;
  status: CreativeStatus;
  share_link: string | null;
  revisions: number;
  client_feedback: string | null;
  approved_at: string | null;
  created_at: string;
}

/** A campaign with everything the list, health and boards need. */
export interface CampaignWithWork extends Campaign {
  campaign_tasks: CampaignTask[];
  campaign_creatives: CampaignCreative[];
  campaign_channels: CampaignChannel[];
}

export interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
}

export interface DepartmentLite {
  id: string;
  name: string;
}

// Generated from the Supabase schema (project mac-cushion-calendar).
// Regenerate after migrations rather than editing by hand.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admins: {
        Row: {
          created_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_adds: {
        Row: {
          app: string
          created_at: string
          event_id: number
          highlighted: boolean
          id: number
          visitor_id: string | null
        }
        Insert: {
          app: string
          created_at?: string
          event_id: number
          id?: never
          visitor_id?: string | null
        }
        Update: {
          app?: string
          created_at?: string
          event_id?: number
          highlighted?: boolean
          id?: never
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calendar_adds_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          active: boolean
          communities: string[]
          communities_checked_at: string | null
          created_at: string
          followers: number | null
          followers_at: string | null
          id: number
          instagram_username: string
          last_checked_at: string | null
          logo_at: string | null
          logo_path: string | null
          name: string
          poll_interval_minutes: number
        }
        Insert: {
          active?: boolean
          communities?: string[]
          communities_checked_at?: string | null
          created_at?: string
          followers?: number | null
          followers_at?: string | null
          id?: never
          instagram_username: string
          last_checked_at?: string | null
          logo_at?: string | null
          logo_path?: string | null
          name: string
          poll_interval_minutes?: number
        }
        Update: {
          active?: boolean
          communities?: string[]
          communities_checked_at?: string | null
          created_at?: string
          followers?: number | null
          followers_at?: string | null
          id?: never
          instagram_username?: string
          last_checked_at?: string | null
          logo_at?: string | null
          logo_path?: string | null
          name?: string
          poll_interval_minutes?: number
        }
        Relationships: []
      }
      event_engagement: {
        Row: {
          action: string
          created_at: string
          event_id: number
          highlighted: boolean
          id: number
          visitor_id: string | null
        }
        Insert: {
          action: string
          created_at?: string
          event_id: number
          highlighted?: boolean
          id?: number
          visitor_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          event_id?: number
          highlighted?: boolean
          id?: number
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_engagement_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_matches: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          event_id: number
          reasons: Json
          rubric_eid: number
          score: number
          status: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          event_id: number
          reasons?: Json
          rubric_eid: number
          score: number
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          event_id?: number
          reasons?: Json
          rubric_eid?: number
          score?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_matches_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_matches_rubric_eid_fkey"
            columns: ["rubric_eid"]
            isOneToOne: false
            referencedRelation: "rubric_events"
            referencedColumns: ["eid"]
          },
        ]
      }
      event_series: {
        Row: {
          active: boolean
          category: string
          club_id: number
          cost: string
          created_at: string
          days: number[]
          description: string | null
          end_time: string | null
          ends_on: string
          food_description: string | null
          has_free_food: boolean
          id: number
          location: string | null
          name: string
          open_to_all: boolean
          skip_dates: string[]
          source_url: string | null
          start_time: string
          starts_on: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          category?: string
          club_id: number
          cost?: string
          created_at?: string
          days: number[]
          description?: string | null
          end_time?: string | null
          ends_on: string
          food_description?: string | null
          has_free_food?: boolean
          id?: number
          location?: string | null
          name: string
          open_to_all?: boolean
          skip_dates?: string[]
          source_url?: string | null
          start_time: string
          starts_on: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          category?: string
          club_id?: number
          cost?: string
          created_at?: string
          days?: number[]
          description?: string | null
          end_time?: string | null
          ends_on?: string
          food_description?: string | null
          has_free_food?: boolean
          id?: number
          location?: string | null
          name?: string
          open_to_all?: boolean
          skip_dates?: string[]
          source_url?: string | null
          start_time?: string
          starts_on?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_series_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          auto_approved: boolean
          category: string
          checked_at: string | null
          club_id: number
          communities: string[]
          communities_checked_at: string | null
          confidence: number | null
          conflicts: Json
          cost: string
          created_at: string
          description: string | null
          ends_at: string | null
          event_type: string
          extracted: Json | null
          flags: string[]
          food_description: string | null
          food_source: string | null
          has_free_food: boolean
          highlighted: boolean
          highlighted_at: string | null
          hosted_by: string | null
          id: number
          image_url: string | null
          location: string | null
          off_campus: boolean
          model: string | null
          name: string
          open_to_all: boolean | null
          post_id: string | null
          price: string | null
          reason: string | null
          registration: string
          registration_checked_at: string | null
          registration_note: string | null
          registration_url: string | null
          registration_where: string | null
          review_notes: string[]
          reviewed_at: string | null
          reviewed_by: string | null
          reviewed_fields: string[]
          rubric_eid: number | null
          series_id: number | null
          schedule_status: string
          signup_required: boolean | null
          source: string
          start_time_known: boolean
          starts_at: string | null
          status: string
          tags: string[]
          ticket_url: string | null
          updated_at: string
        }
        Insert: {
          auto_approved?: boolean
          category?: string
          checked_at?: string | null
          club_id: number
          communities?: string[]
          communities_checked_at?: string | null
          confidence?: number | null
          conflicts?: Json
          cost?: string
          created_at?: string
          description?: string | null
          ends_at?: string | null
          event_type?: string
          extracted?: Json | null
          flags?: string[]
          food_description?: string | null
          food_source?: string | null
          has_free_food?: boolean
          highlighted?: boolean
          highlighted_at?: string | null
          hosted_by?: string | null
          id?: never
          image_url?: string | null
          location?: string | null
          off_campus?: boolean
          model?: string | null
          name: string
          open_to_all?: boolean | null
          post_id?: string | null
          price?: string | null
          reason?: string | null
          registration?: string
          registration_checked_at?: string | null
          registration_note?: string | null
          registration_url?: string | null
          registration_where?: string | null
          review_notes?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_fields?: string[]
          rubric_eid?: number | null
          series_id?: number | null
          schedule_status?: string
          signup_required?: boolean | null
          source?: string
          start_time_known?: boolean
          starts_at?: string | null
          status?: string
          tags?: string[]
          ticket_url?: string | null
          updated_at?: string
        }
        Update: {
          auto_approved?: boolean
          category?: string
          checked_at?: string | null
          club_id?: number
          communities?: string[]
          communities_checked_at?: string | null
          confidence?: number | null
          conflicts?: Json
          cost?: string
          created_at?: string
          description?: string | null
          ends_at?: string | null
          event_type?: string
          extracted?: Json | null
          flags?: string[]
          food_description?: string | null
          food_source?: string | null
          has_free_food?: boolean
          highlighted?: boolean
          highlighted_at?: string | null
          hosted_by?: string | null
          id?: never
          image_url?: string | null
          location?: string | null
          off_campus?: boolean
          model?: string | null
          name?: string
          open_to_all?: boolean | null
          post_id?: string | null
          price?: string | null
          reason?: string | null
          registration?: string
          registration_checked_at?: string | null
          registration_note?: string | null
          registration_url?: string | null
          registration_where?: string | null
          review_notes?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_fields?: string[]
          rubric_eid?: number | null
          series_id?: number | null
          schedule_status?: string
          signup_required?: boolean | null
          source?: string
          start_time_known?: boolean
          starts_at?: string | null
          status?: string
          tags?: string[]
          ticket_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_rubric_eid_fkey"
            columns: ["rubric_eid"]
            isOneToOne: true
            referencedRelation: "rubric_events"
            referencedColumns: ["eid"]
          },
          {
            foreignKeyName: "events_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "event_series"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          contact: string | null
          created_at: string
          done: boolean
          event_id: number | null
          id: number
          message: string
          page_url: string | null
          type: string
          user_agent: string | null
        }
        Insert: {
          contact?: string | null
          created_at?: string
          done?: boolean
          event_id?: number | null
          id?: never
          message: string
          page_url?: string | null
          type: string
          user_agent?: string | null
        }
        Update: {
          contact?: string | null
          created_at?: string
          done?: boolean
          event_id?: number | null
          id?: never
          message?: string
          page_url?: string | null
          type?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      fetch_logs: {
        Row: {
          attempt: number
          backend: string
          club_id: number | null
          created_at: string
          detail: string | null
          http_status: number | null
          id: number
          outcome: string
          response_bytes: number
          username: string
          via: string | null
        }
        Insert: {
          attempt: number
          backend: string
          club_id?: number | null
          created_at?: string
          detail?: string | null
          http_status?: number | null
          id?: never
          outcome: string
          response_bytes?: number
          username: string
          via?: string | null
        }
        Update: {
          attempt?: number
          backend?: string
          club_id?: number | null
          created_at?: string
          detail?: string | null
          http_status?: number | null
          id?: never
          outcome?: string
          response_bytes?: number
          username?: string
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fetch_logs_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      llm_usage: {
        Row: {
          cache_creation_input_tokens: number
          cache_read_input_tokens: number
          cost_usd: number | null
          created_at: string
          id: number
          input_tokens: number
          model: string
          output_tokens: number
          post_id: string | null
          purpose: string | null
          stop_reason: string | null
        }
        Insert: {
          cache_creation_input_tokens?: number
          cache_read_input_tokens?: number
          cost_usd?: number | null
          created_at?: string
          id?: never
          input_tokens?: number
          model: string
          output_tokens?: number
          post_id?: string | null
          purpose?: string | null
          stop_reason?: string | null
        }
        Update: {
          cache_creation_input_tokens?: number
          cache_read_input_tokens?: number
          cost_usd?: number | null
          created_at?: string
          id?: never
          input_tokens?: number
          model?: string
          output_tokens?: number
          post_id?: string | null
          purpose?: string | null
          stop_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "claude_usage_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          caption: string
          caption_changed_at: string | null
          club_id: number
          created_at: string
          deleted_at: string | null
          extracted_at: string | null
          extraction: Json | null
          extraction_error: string | null
          extraction_status: string
          fetched_via: string
          first_pass: Json | null
          id: string
          image_path: string | null
          image_url: string | null
          media_type: string | null
          permalink: string
          posted_at: string
          previous_caption: string | null
          raw: Json | null
          read_batch: string | null
          rechecked_at: string | null
          shortcode: string
          username: string
        }
        Insert: {
          caption?: string
          caption_changed_at?: string | null
          club_id: number
          created_at?: string
          deleted_at?: string | null
          extracted_at?: string | null
          extraction?: Json | null
          extraction_error?: string | null
          extraction_status?: string
          fetched_via: string
          first_pass?: Json | null
          id: string
          image_path?: string | null
          image_url?: string | null
          media_type?: string | null
          permalink: string
          posted_at: string
          previous_caption?: string | null
          raw?: Json | null
          read_batch?: string | null
          rechecked_at?: string | null
          shortcode: string
          username: string
        }
        Update: {
          caption?: string
          caption_changed_at?: string | null
          club_id?: number
          created_at?: string
          deleted_at?: string | null
          extracted_at?: string | null
          extraction?: Json | null
          extraction_error?: string | null
          extraction_status?: string
          fetched_via?: string
          first_pass?: Json | null
          id?: string
          image_path?: string | null
          image_url?: string | null
          media_type?: string | null
          permalink?: string
          posted_at?: string
          previous_caption?: string | null
          raw?: Json | null
          read_batch?: string | null
          rechecked_at?: string | null
          shortcode?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      rubric_events: {
        Row: {
          address: string | null
          category: string | null
          changed_at: string
          collaborator_ids: number[]
          content_hash: string
          description: string | null
          detail: Json | null
          detail_fetched_at: string | null
          eid: number
          ends_at: string | null
          first_seen_at: string
          image_url: string | null
          last_seen_at: string
          location: string | null
          missing_since: string | null
          price_info: string | null
          rubric_status: string | null
          search: Json
          society_id: number
          starts_at: string
          tickets: Json
          title: string
          url: string
        }
        Insert: {
          address?: string | null
          category?: string | null
          changed_at?: string
          collaborator_ids?: number[]
          content_hash: string
          description?: string | null
          detail?: Json | null
          detail_fetched_at?: string | null
          eid: number
          ends_at?: string | null
          first_seen_at?: string
          image_url?: string | null
          last_seen_at?: string
          location?: string | null
          missing_since?: string | null
          price_info?: string | null
          rubric_status?: string | null
          search: Json
          society_id: number
          starts_at: string
          tickets?: Json
          title: string
          url: string
        }
        Update: {
          address?: string | null
          category?: string | null
          changed_at?: string
          collaborator_ids?: number[]
          content_hash?: string
          description?: string | null
          detail?: Json | null
          detail_fetched_at?: string | null
          eid?: number
          ends_at?: string | null
          first_seen_at?: string
          image_url?: string | null
          last_seen_at?: string
          location?: string | null
          missing_since?: string | null
          price_info?: string | null
          rubric_status?: string | null
          search?: Json
          society_id?: number
          starts_at?: string
          tickets?: Json
          title?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "rubric_events_society_id_fkey"
            columns: ["society_id"]
            isOneToOne: false
            referencedRelation: "rubric_societies"
            referencedColumns: ["society_id"]
          },
        ]
      }
      rubric_societies: {
        Row: {
          aliases: string[]
          club_id: number | null
          extra_club_ids: number[]
          first_seen_at: string
          instagram_username: string | null
          match_method: string | null
          match_score: number | null
          match_status: string
          name: string
          raw: Json | null
          society_id: number
          updated_at: string
        }
        Insert: {
          aliases?: string[]
          club_id?: number | null
          extra_club_ids?: number[]
          first_seen_at?: string
          instagram_username?: string | null
          match_method?: string | null
          match_score?: number | null
          match_status?: string
          name: string
          raw?: Json | null
          society_id: number
          updated_at?: string
        }
        Update: {
          aliases?: string[]
          club_id?: number | null
          extra_club_ids?: number[]
          first_seen_at?: string
          instagram_username?: string | null
          match_method?: string | null
          match_score?: number | null
          match_status?: string
          name?: string
          raw?: Json | null
          society_id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rubric_societies_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      scans: {
        Row: {
          created_at: string
          id: number
          path: string
          user_agent: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string
        }
        Insert: {
          created_at?: string
          id?: number
          path: string
          user_agent?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source: string
        }
        Update: {
          created_at?: string
          id?: number
          path?: string
          user_agent?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string
        }
        Relationships: []
      }
      busy_blocks: {
        Row: {
          created_at: string
          end_minute: number
          id: number
          source: string
          start_minute: number
          term_ends_on: string
          user_id: string
          weekday: number
        }
        Insert: {
          created_at?: string
          end_minute: number
          id?: never
          source: string
          start_minute: number
          term_ends_on: string
          user_id: string
          weekday: number
        }
        Update: {
          created_at?: string
          end_minute?: number
          id?: never
          source?: string
          start_minute?: number
          term_ends_on?: string
          user_id?: string
          weekday?: number
        }
        Relationships: []
      }
      club_follows: {
        Row: {
          club_id: number
          created_at: string
          user_id: string
        }
        Insert: {
          club_id: number
          created_at?: string
          user_id: string
        }
        Update: {
          club_id?: number
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_consents: {
        Row: {
          granted_at: string
          id: number
          source: string
          type: string
          user_id: string
          withdrawn_at: string | null
          withdrawn_source: string | null
          wording: string | null
        }
        Insert: {
          granted_at?: string
          id?: never
          source: string
          type: string
          user_id: string
          withdrawn_at?: string | null
          withdrawn_source?: string | null
          wording?: string | null
        }
        Update: {
          granted_at?: string
          id?: never
          source?: string
          type?: string
          user_id?: string
          withdrawn_at?: string | null
          withdrawn_source?: string | null
          wording?: string | null
        }
        Relationships: []
      }
      email_sends: {
        Row: {
          created_at: string
          dedupe_key: string
          error: string | null
          event_ids: number[]
          id: number
          kind: string
          provider_id: string | null
          sent_at: string | null
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          dedupe_key: string
          error?: string | null
          event_ids?: number[]
          id?: never
          kind: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          error?: string | null
          event_ids?: number[]
          id?: never
          kind?: string
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      event_reminders: {
        Row: {
          created_at: string
          event_id: number
          user_id: string
        }
        Insert: {
          created_at?: string
          event_id: number
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: number
          user_id?: string
        }
        Relationships: []
      }
      member_days: {
        Row: {
          day: string
          user_id: string
        }
        Insert: {
          day: string
          user_id: string
        }
        Update: {
          day?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email_club_posts: boolean
          email_digest: boolean
          email_reminders: boolean
          email_token: string
          founding_member: boolean
          id: string
          member_number: number | null
          onboarded_at: string | null
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email_club_posts?: boolean
          email_digest?: boolean
          email_reminders?: boolean
          email_token?: string
          founding_member?: boolean
          id: string
          member_number?: number | null
          onboarded_at?: string | null
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email_club_posts?: boolean
          email_digest?: boolean
          email_reminders?: boolean
          email_token?: string
          founding_member?: boolean
          id?: string
          member_number?: number | null
          onboarded_at?: string | null
        }
        Relationships: []
      }
      user_interests: {
        Row: {
          created_at: string
          interest: string
          user_id: string
        }
        Insert: {
          created_at?: string
          interest: string
          user_id: string
        }
        Update: {
          created_at?: string
          interest?: string
          user_id?: string
        }
        Relationships: []
      }
      visits: {
        Row: {
          created_at: string
          id: number
          is_new: boolean
          path: string | null
          referrer_source: string | null
          visitor_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          is_new?: boolean
          path?: string | null
          referrer_source?: string | null
          visitor_id: string
        }
        Update: {
          created_at?: string
          id?: never
          is_new?: boolean
          path?: string | null
          referrer_source?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      engagement_per_visitor: {
        Row: {
          calendar_adds_per_visitor: number | null
          instagram_per_visitor: number | null
          opens_per_visitor: number | null
          tickets_per_visitor: number | null
          visitors: number | null
          week: string | null
        }
        Relationships: []
      }
      event_traction: {
        Row: {
          added: number | null
          calendar_menu: number | null
          event_id: number | null
          highlighted: boolean | null
          instagram: number | null
          opened: number | null
          seen: number | null
          tickets: number | null
        }
        Relationships: [
          {
            foreignKeyName: "event_engagement_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_active: {
        Row: {
          new_visitors: number | null
          returning_visitors: number | null
          visitors: number | null
          week: string | null
        }
        Relationships: []
      }
      weekly_retention: {
        Row: {
          cohort_week: string | null
          new_visitors: number | null
          week_1_pct: number | null
          week_2_pct: number | null
          week_4_pct: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      email_recipients: {
        Args: never
        Returns: {
          display_name: string
          email: string
          email_club_posts: boolean
          email_digest: boolean
          email_reminders: boolean
          email_token: string
          user_id: string
        }[]
      }
      member_totals: { Args: never; Returns: Json }
      set_email_choice: {
        Args: { choice: string; enabled: boolean; how: string; shown?: string }
        Returns: undefined
      }
      unsubscribe: {
        Args: { choice: string; how: string; token: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DefaultSchema = Omit<Database, "__InternalSupabase">["public"]

export type Tables<T extends keyof DefaultSchema["Tables"]> = DefaultSchema["Tables"][T]["Row"]

import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { BACKEND_URL } from '../lib/api';
import { EmailReview } from './EmailReview';
import { CountryFlag } from './CountryFlag';
import {
  X,
  Search,
  Loader2,
  FileSpreadsheet,
  Building2,
  Globe,
  Mail,
  MapPin,
  MessageSquare,
  Calendar,
  CheckCircle2,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export interface Lead {
  id: string;
  sheet_row_index?: number;
  company_name: string;
  business_name: string;
  website: string;
  email: string;
  contact_phone?: string;
  country: string;
  search_keyword: string;
  scraping_status?: string;
  ai_status: string;
  email_generation_status: string;
  email_status: string;
  reply_status: string;
  reply_time?: string;
  ai_reply_status?: string;
  conversation_status?: string;
  meeting_status?: string;
  calendly_booking?: string;
  generated_email_subject?: string;
  generated_email_body?: string;
}

interface ViewDataModalProps {
  campaignId: string;
  campaignName: string;
  spreadsheetUrl?: string;
  initialFilter?: 'all' | 'blocked' | 'sent' | 'replies' | 'review';
  onClose: () => void;
}

export function ViewDataModal({
  campaignId,
  campaignName,
  spreadsheetUrl,
  initialFilter = 'all',
  onClose,
}: ViewDataModalProps) {
  const { session } = useAuthStore();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'blocked' | 'sent' | 'replies' | 'review'>(initialFilter);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<{ total: number; replies: number; sent: number; blocked: number; review?: number }>({
    total: 0,
    replies: 0,
    sent: 0,
    blocked: 0,
  });
  const [reviewLead, setReviewLead] = useState<Lead | null>(null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);


  const fetchLeads = async (pageNumber: number, searchQuery: string, filterMode: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/campaigns/${campaignId}/leads?page=${pageNumber}&limit=50&search=${encodeURIComponent(
          searchQuery
        )}&status=${filterMode}`,
        {
          headers: { Authorization: `Bearer ${session?.access_token}` },
        }
      );
      if (res.ok) {
        const data = await res.json();
        setLeads(data.leads || []);
        setTotalPages(data.totalPages || 1);
        setTotal(data.total || 0);
        if (data.stats) {
          setStats(data.stats);
        }
      }

    } catch (err) {
      console.error('Failed to fetch leads for modal:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (session) {
      fetchLeads(page, search, statusFilter);
    }
  }, [session, page, statusFilter]);

  // Debounced search
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      setPage(1);
      if (session) fetchLeads(1, search, statusFilter);
    }, 400);
    return () => clearTimeout(delayDebounceFn);
  }, [search]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/85 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full max-w-6xl max-h-[90vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
                {campaignName}
              </h2>
              {stats.replies > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {stats.replies} Replies
                </span>
              )}
            </div>
            <span className="text-xs text-zinc-500 mt-1 block font-mono">
              Campaign: {campaignId} • {stats.total} Total Leads In Google Sheet
            </span>
          </div>

          <div className="flex items-center gap-3">
            {spreadsheetUrl && (
              <a
                href={spreadsheetUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 px-3.5 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 rounded-lg text-xs font-semibold transition-colors"
              >
                <FileSpreadsheet className="h-4 w-4" /> Open Sheet ↗
              </a>
            )}
            <button
              onClick={onClose}
              className="p-2 hover:bg-zinc-800 text-zinc-400 hover:text-white rounded-lg transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Toolbar & Filter Tabs */}
        <div className="px-6 py-3 border-b border-zinc-800/60 bg-zinc-950/70 flex flex-wrap items-center justify-between gap-4">
          <div className="relative flex-1 min-w-[260px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Search companies, emails, or reply snippets..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-violet-500/50"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setStatusFilter('all');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${statusFilter === 'all'
                  ? 'bg-zinc-800 text-white border border-zinc-700'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
            >
              All Leads ({stats.total})
            </button>

            <button
              onClick={() => {
                setStatusFilter('replies');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${statusFilter === 'replies'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-amber-300 border border-transparent'
                }`}
            >
              <MessageSquare className="h-3.5 w-3.5 text-amber-400" />
              Replies & Meets ({stats.replies})
            </button>

            <button
              onClick={() => {
                setStatusFilter('sent');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${statusFilter === 'sent'
                  ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-600/50'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-emerald-300 border border-transparent'
                }`}
            >
              Sent ({stats.sent})
            </button>

            <button
              onClick={() => {
                setStatusFilter('blocked');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${statusFilter === 'blocked'
                  ? 'bg-red-950/80 text-red-300 border border-red-600/50'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-red-300 border border-transparent'
                }`}
            >
              Blocked / Pending ({stats.blocked})
            </button>

            <button
              onClick={() => {
                setStatusFilter('review');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${statusFilter === 'review'
                  ? 'bg-violet-950/80 text-violet-200 border border-violet-600/50'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-violet-300 border border-transparent'
                }`}
            >
              Needs review ({stats.review ?? 0})
            </button>
          </div>
        </div>

        {/* Informational Context Banner for Replies Filter */}
        {statusFilter === 'replies' && (
          <div className="px-6 py-2.5 bg-amber-950/30 border-b border-amber-900/30 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-amber-300 font-medium">
              <MessageSquare className="h-4 w-4 text-amber-400 flex-shrink-0" />
              Showing leads who replied to outreach or scheduled a Calendly meeting ({total} found)
            </div>
            <span className="text-zinc-400 text-[11px] hidden sm:inline">
              When a prospect responds asking for a demo or call, an automated reply with your Calendly booking link is sent.
            </span>
          </div>
        )}

        {/* Data Table */}
        <div className="flex-1 overflow-auto p-0">
          <table className="w-full text-left border-collapse">
            <thead className="bg-zinc-900/70 sticky top-0 z-10 backdrop-blur-sm border-b border-zinc-800">
              <tr>
                <th className="px-6 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Company & Website
                </th>
                <th className="px-6 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Contact Email
                </th>
                <th className="px-6 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Campaign Outreach
                </th>
                <th className="px-6 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Prospect Reply & Sentiment
                </th>
                <th className="px-6 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                  Meeting & Calendly
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50 text-sm">
              {loading && leads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center text-zinc-500">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-violet-400" />
                    <span className="text-xs text-zinc-400 mt-2 block">Loading campaign lead rows...</span>
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-16 text-center text-zinc-500">
                    {statusFilter === 'replies' ? (
                      <div className="max-w-md mx-auto">
                        <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto mb-3">
                          <MessageSquare className="h-6 w-6 text-amber-400" />
                        </div>
                        <h4 className="text-sm font-bold text-zinc-200">No Prospect Replies Yet</h4>
                        <p className="text-xs text-zinc-400 mt-1">
                          When leads reply to your outreach emails, their message snippet, sentiment, and automated
                          Calendly booking links will appear here immediately.
                        </p>
                        <button
                          onClick={() => setStatusFilter('all')}
                          className="mt-4 px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 rounded-lg transition-colors cursor-pointer"
                        >
                          View All Leads ({stats.total})
                        </button>
                      </div>
                    ) : statusFilter === 'blocked' ? (
                      'No blocked or pending leads found in this campaign.'
                    ) : (
                      'No leads found matching your criteria.'
                    )}
                  </td>
                </tr>
              ) : (
                leads.map((lead) => {
                  const hasReply =
                    lead.reply_status === 'Reply Received' ||
                    lead.reply_status === 'Replied' ||
                    (lead.conversation_status &&
                      lead.conversation_status !== 'Pending' &&
                      lead.conversation_status !== '');

                  const isExpanded = expandedRowId === lead.id;

                  return (
                    <tr
                      key={lead.id}
                      className={`hover:bg-zinc-900/40 transition-colors ${hasReply ? 'bg-amber-500/[0.02]' : ''
                        }`}
                    >
                      {/* Company & Website */}
                      <td className="px-6 py-4 align-top">
                        <div className="font-semibold text-zinc-200 flex items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 text-zinc-500 flex-shrink-0" />
                          <span className="truncate max-w-[180px]">
                            {lead.company_name || lead.business_name || 'N/A'}
                          </span>
                        </div>
                        {lead.website && (
                          <a
                            href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-blue-400 hover:underline flex items-center gap-1 mt-1 truncate max-w-[180px]"
                          >
                            <Globe className="h-3 w-3 flex-shrink-0" /> {lead.website}
                          </a>
                        )}
                        <div className="flex items-center gap-1 mt-1.5">
                          {lead.country && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800">
                              <CountryFlag country={lead.country} width={20} showName />
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Contact Email */}
                      <td className="px-6 py-4 align-top">
                        <div className="text-zinc-200 font-mono text-xs flex items-center gap-2">
                          <Mail className="h-3.5 w-3.5 text-zinc-400 flex-shrink-0" />
                          <span className="select-all">{lead.email}</span>
                        </div>
                        {lead.contact_phone && lead.contact_phone !== 'N/A' && (
                          <div className="text-[10px] text-zinc-500 mt-1">
                            Tel: {lead.contact_phone}
                          </div>
                        )}
                        {lead.sheet_row_index && (
                          <div className="text-[9px] text-zinc-600 font-mono mt-1">
                            Row #{lead.sheet_row_index}
                          </div>
                        )}
                      </td>

                      {/* Campaign Outreach */}
                      <td className="px-6 py-4 align-top">
                        <div className="flex flex-col gap-1.5 text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <span className="text-zinc-500 text-[10px] font-bold uppercase">AI:</span>
                            <span
                              className={`text-[10px] font-semibold ${lead.ai_status === 'Completed' ? 'text-violet-400' : 'text-zinc-400'
                                }`}
                            >
                              {lead.ai_status || 'Pending'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-zinc-500 text-[10px] font-bold uppercase">Send:</span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${lead.email_status === 'Sent'
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : lead.email_status === 'Blocked'
                                    ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                            >
                              {lead.email_status || 'Pending'}
                            </span>
                          </div>
                          {lead.email_status !== 'Sent' && ['Ready', 'Manual Review'].includes(lead.email_generation_status || '') && lead.sheet_row_index && (
                            <button
                              type="button"
                              onClick={() => setReviewLead(lead)}
                              className="w-fit rounded bg-violet-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-violet-500 cursor-pointer"
                            >
                              {lead.email_generation_status === 'Ready' ? 'View or edit email' : 'Review email'}
                            </button>
                          )}
                          {lead.generated_email_subject && (
                            <div
                              className="text-[10px] text-zinc-500 truncate max-w-[160px] mt-0.5"
                              title={lead.generated_email_subject}
                            >
                              Sub: {lead.generated_email_subject}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Prospect Reply & Sentiment */}
                      <td className="px-6 py-4 align-top">
                        {hasReply ? (
                          <div className="flex flex-col gap-1.5 max-w-sm">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                                <MessageSquare className="h-3 w-3 text-amber-400" /> Reply Received
                              </span>
                              {lead.ai_reply_status && lead.ai_reply_status !== 'Pending' && (
                                <span className="text-[10px] text-zinc-300 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800">
                                  {lead.ai_reply_status}
                                </span>
                              )}
                            </div>

                            {lead.conversation_status && lead.conversation_status !== 'Pending' ? (
                              <div className="p-2.5 bg-zinc-900/90 border border-zinc-800 rounded-lg text-xs text-zinc-200">
                                <div className="flex items-center justify-between text-[9px] uppercase font-bold text-zinc-500 mb-1">
                                  <span>Prospect Snippet</span>
                                  {lead.conversation_status.length > 70 && (
                                    <button
                                      onClick={() => setExpandedRowId(isExpanded ? null : lead.id)}
                                      className="text-amber-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                                    >
                                      {isExpanded ? (
                                        <>
                                          Less <ChevronUp className="h-3 w-3" />
                                        </>
                                      ) : (
                                        <>
                                          More <ChevronDown className="h-3 w-3" />
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <p
                                  className={`italic text-zinc-200 text-[11px] leading-relaxed ${isExpanded ? '' : 'line-clamp-2'
                                    }`}
                                >
                                  &ldquo;{lead.conversation_status}&rdquo;
                                </p>
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-500 italic">
                                Reply recorded in Gmail inbox
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-500 text-xs italic">Awaiting prospect response...</span>
                        )}
                      </td>

                      {/* Meeting & Calendly */}
                      <td className="px-6 py-4 align-top">
                        {lead.meeting_status === 'Calendly Booked' ? (
                          <div className="flex flex-col gap-1.5">
                            <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 w-fit shadow-[0_0_12px_rgba(16,185,129,0.2)]">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              Calendly Booked
                            </span>
                            {lead.calendly_booking && (
                              <a
                                href={lead.calendly_booking}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 hover:underline"
                              >
                                View Slot <ArrowUpRight className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ) : lead.meeting_status === 'Meeting Requested' ? (
                          <div className="flex flex-col gap-1.5">
                            <span className="px-2.5 py-1 bg-violet-500/20 text-violet-300 border border-violet-500/40 rounded-lg text-xs font-bold flex items-center gap-1.5 w-fit">
                              <Calendar className="h-3.5 w-3.5 text-violet-400" />
                              Link Sent to Client
                            </span>
                            {lead.calendly_booking ? (
                              <a
                                href={lead.calendly_booking}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-400 hover:text-violet-300 hover:underline"
                              >
                                Calendly Link <ArrowUpRight className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-[10px] text-zinc-500">Calendly link dispatched</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-600 text-xs font-mono">No meeting scheduled</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer / Pagination */}
        <div className="px-6 py-3.5 border-t border-zinc-800/60 bg-zinc-900/50 flex items-center justify-between">
          <span className="text-xs text-zinc-500 font-mono">
            Showing {leads.length > 0 ? (page - 1) * 50 + 1 : 0} to{' '}
            {Math.min(page * 50, total)} of {total} leads
          </span>
          <div className="flex gap-2">
            <button
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded text-xs font-semibold text-zinc-300 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span className="text-xs text-zinc-400 self-center px-2">
              Page {page} of {totalPages}
            </span>
            <button
              disabled={page === totalPages || totalPages === 0}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded text-xs font-semibold text-zinc-300 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
      {reviewLead && (
        <EmailReview
          campaignId={campaignId}
          lead={reviewLead}
          onClose={() => setReviewLead(null)}
          onApproved={() => {
            setReviewLead(null);
            fetchLeads(page, search, statusFilter);
          }}
        />
      )}
    </div>
  );
}

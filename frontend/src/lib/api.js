import { supabase } from './supabase';
import { v4 as uuidv4 } from 'uuid';
import { weekendDatesBetween } from './pedagogie';
import { PROGRAM_TEMPLATES } from './programTemplates';
import { COMMISSION_EXCLUDED_FORMATIONS } from './finance';

/**
 * A shim that implements the python backend logic using Supabase directly,
 * but keeps the exact same axios-like interface (e.g., api.get().data).
 */

const getRole = async (userId) => {
  const { data } = await supabase.from('users').select('role').eq('id', userId).single();
  return data?.role;
};

// "Participant" is a subset of "Inscrit" (someone who attended was necessarily
// enrolled first), not a separate bucket — so anywhere we report the total
// enrolled count, both statuses have to count as "inscrit".
const isEnrolled = (l) => l.status === 'Inscrit' || l.status === 'Participant';

// Helper to mimic axios response
const res = (data) => ({ data });

// A PostgREST error isn't always in .message — a check constraint or FK
// violation often puts the useful text in .details/.hint instead, leaving
// .message empty and every toast showing a bare, useless "Erreur".
const errMsg = (error) => error?.message || error?.details || error?.hint || (error ? JSON.stringify(error) : 'Erreur inconnue');

export const api = {
  get: async (url, config = {}) => {
    const params = config.params || {};
    
    if (url === '/auth/me') {
      const uId = localStorage.getItem('panacee_user_id');
      if (!uId) throw new Error('Not logged in');
      const { data } = await supabase.from('users').select('*').eq('id', uId).single();
      if (!data) throw new Error('User not found');
      if (data.active === false) throw new Error('Compte désactivé');
      return res({ user: data });
    }
    
    if (url === '/users') {
      const { data } = await supabase.from('users').select('*');
      return res({ users: data });
    }
    
    if (url === '/users/vendeurs') {
      const { data } = await supabase.from('users').select('*').eq('role', 'vendeur');
      // Without a marathon_id, callers need the raw full list (e.g. Marathons'
      // per-course exclusion picker, or Leads' own assignment dropdown, which
      // already does its own active/excluded filtering). With one, an inactive
      // vendeur (someone who left) only belongs in that marathon's filters if
      // they actually have leads there — otherwise they'd clutter every other
      // course's vendor list forever after leaving.
      if (!params.marathon_id) return res({ vendeurs: data });
      const { data: leadRows, error: leadErr } = await supabase.from('leads').select('vendeur_id').eq('marathon_id', params.marathon_id);
      if (leadErr) throw new Error(leadErr.message);
      const vendeurIdsWithLeads = new Set((leadRows || []).map(l => l.vendeur_id));
      const vendeurs = (data || []).filter(v => v.active !== false || vendeurIdsWithLeads.has(v.id));
      return res({ vendeurs });
    }

    if (url === '/users/professeurs') {
      const { data } = await supabase.from('users').select('*').eq('role', 'professeur');
      return res({ professeurs: data });
    }
    
    if (url === '/marathons') {
      const { data } = await supabase.from('marathons').select('*').eq('active', true);
      return res({ marathons: data });
    }
    
    if (url === '/marathons/all') {
      const { data } = await supabase.from('marathons').select('*');
      return res({ marathons: data });
    }
    
    if (url.match(/^\/marathons\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data } = await supabase.from('marathons').select('*').eq('id', id).single();
      return res({ marathon: data });
    }
    
    if (url.match(/^\/marathons\/([^/]+)\/time-remaining$/)) {
      const id = url.split('/')[2];
      const { data } = await supabase.from('marathons').select('*').eq('id', id).single();
      if (!data || !data.end_date) return res({ days_remaining: null, alert: null, time_percentage: 0 });
      
      const end = new Date(data.end_date);
      const today = new Date();
      if (end <= today) return res({ days_remaining: 0, alert: "Marathon terminée", time_percentage: 100 });
      
      let days = 0;
      let curr = new Date(today);
      while (curr < end) {
        curr.setDate(curr.getDate() + 1);
        if (curr.getDay() !== 0) days++; // skip sundays
      }
      
      let time_percentage = 0;
      if (data.start_date) {
        const start = new Date(data.start_date);
        const total = (end - start) / (1000 * 60 * 60 * 24);
        const elapsed = (today - start) / (1000 * 60 * 60 * 24);
        if (total > 0) time_percentage = Math.min(Math.max((elapsed / total) * 100, 0), 100).toFixed(1);
      }
      return res({
        days_remaining: days,
        alert: days <= 3 ? "Marathon proche de la fin" : days <= 7 ? "Moins d'une semaine restante" : null,
        time_percentage: Number(time_percentage)
      });
    }
    
    if (url === '/leads') {
      let q = supabase.from('leads').select('*').eq('marathon_id', params.marathon_id);
      if (params.vendeur_id) q = q.eq('vendeur_id', params.vendeur_id);
      if (params.status) q = q.eq('status', params.status);
      if (params.date) q = q.eq('date', params.date);
      const { data } = await q.order('date', { ascending: false });
      return res({ leads: data });
    }
    
    if (url === '/leads/count') {
      let q = supabase.from('leads').select('*', { count: 'exact', head: true }).eq('marathon_id', params.marathon_id);
      if (params.exclude_status) q = q.neq('status', params.exclude_status);
      const { count } = await q;
      return res({ count: count || 0 });
    }

    if (url === '/leads/marathon-ids') {
      // Powers "which marathons does this vendeur even have a lead in" — a
      // vendeur can be attached to several courses, but a course they've
      // never touched shouldn't clutter their own Paiement & Commission
      // picker. Only Inscrit/Participant leads are commission-relevant — a
      // Contact/Prospect that never enrolled shouldn't pull a marathon in.
      if (!params.vendeur_id) throw new Error('vendeur_id requis');
      const { data, error } = await supabase.from('leads').select('marathon_id')
        .eq('vendeur_id', params.vendeur_id).in('status', ['Inscrit', 'Participant']);
      if (error) throw new Error(errMsg(error));
      const marathon_ids = [...new Set((data || []).map(l => l.marathon_id))];
      return res({ marathon_ids });
    }

    if (url.match(/^\/leads\/by-code\/([^/]+)$/)) {
      const raw = decodeURIComponent(url.split('/')[3] || '');
      // Public verification lookup: match the printed certificate_code first,
      // falling back to the lead's own UUID so certificates issued before this
      // code existed (whose QR still points at the old /verificar/<uuid> link)
      // stay verifiable. Validated before querying since it's user-supplied.
      if (!/^[A-Za-z0-9-]{1,64}$/.test(raw)) return res({ lead: null });
      let { data } = await supabase.from('leads').select('*').eq('certificate_code', raw).maybeSingle();
      if (!data) {
        ({ data } = await supabase.from('leads').select('*').eq('id', raw).maybeSingle());
      }
      return res({ lead: data });
    }

    if (url.match(/^\/leads\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data } = await supabase.from('leads').select('*').eq('id', id).single();
      return res({ lead: data });
    }

    if (url === '/dashboard/vendeur') {
      let q = supabase.from('leads').select('status, date').eq('marathon_id', params.marathon_id).eq('vendeur_id', params.vendeur_id);
      
      if (params.period && !['all', 'custom'].includes(params.period)) {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - parseInt(params.period));
        q = q.gte('date', cutoff.toISOString().split('T')[0]);
      }
      if (params.start_date && params.end_date) {
        q = q.gte('date', params.start_date).lte('date', params.end_date);
      }
      
      const { data: leads } = await q;
      const total_leads = leads.length;
      const inscrits = leads.filter(l => isEnrolled(l)).length;
      const tres_interesses = leads.filter(l => l.status === 'Très intéressé').length;
      
      const { data: mar } = await supabase.from('marathons').select('objectif_par_vendeur').eq('id', params.marathon_id).single();
      const objectif = (mar?.objectif_par_vendeur || {})[params.vendeur_id] || 0;
      
      return res({
        total_leads, inscrits, tres_interesses,
        taux_conversion: objectif > 0 ? Number(((inscrits / objectif) * 100).toFixed(1)) : 0,
        taux_closing: tres_interesses > 0 ? Number(((inscrits / tres_interesses) * 100).toFixed(1)) : 0,
        objectif,
        progression: objectif > 0 ? Math.min(Number(((inscrits / objectif) * 100).toFixed(1)), 100) : 0
      });
    }

    if (url === '/dashboard/admin') {
      let q = supabase.from('leads').select('*').eq('marathon_id', params.marathon_id);
      if (params.vendeur_id) q = q.eq('vendeur_id', params.vendeur_id);
      if (params.period && !['all', 'custom'].includes(params.period)) {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - parseInt(params.period));
        q = q.gte('date', cutoff.toISOString().split('T')[0]);
      }
      if (params.start_date && params.end_date) {
        q = q.gte('date', params.start_date).lte('date', params.end_date);
      }
      
      const { data: leads } = await q;
      const total_leads = leads.length;
      const inscrits = leads.filter(l => isEnrolled(l)).length;
      const tres_interesses = leads.filter(l => l.status === 'Très intéressé').length;
      
      const { data: mar } = await supabase.from('marathons').select('*').eq('id', params.marathon_id).single();
      const objectif_total = mar?.objectif_total || 0;
      
      const { data: vendeurs } = await supabase.from('users').select('*').eq('role', 'vendeur');
      // vendeur_stats always breaks down every vendor for this marathon, regardless
      // of whether params.vendeur_id narrowed the `leads` query above — so which
      // vendors have leads here has to come from a separate, unfiltered query, not
      // from `leads` itself. Someone inactive (left the company) only stays in this
      // marathon's breakdown if they actually have leads in it.
      const { data: allMarathonLeads } = await supabase.from('leads').select('vendeur_id').eq('marathon_id', params.marathon_id);
      const vendeurIdsWithLeads = new Set((allMarathonLeads || []).map(l => l.vendeur_id));
      const vendeur_stats = vendeurs.filter(v => v.active !== false || vendeurIdsWithLeads.has(v.id)).map(v => {
        const vLeads = leads.filter(l => l.vendeur_id === v.id);
        const vInscrits = vLeads.filter(l => isEnrolled(l)).length;
        const vTresInteresses = vLeads.filter(l => l.status === 'Très intéressé').length;
        const vTotal = vLeads.length;
        const vObj = (mar?.objectif_par_vendeur || {})[v.id] || 0;
        return {
          vendeur_id: v.id,
          vendeur_name: v.name,
          total_leads: vTotal,
          inscrits: vInscrits,
          objectif: vObj,
          taux_conversion: vObj > 0 ? Number(((vInscrits / vObj) * 100).toFixed(1)) : 0,
          taux_closing: vTresInteresses > 0 ? Number(((vInscrits / vTresInteresses) * 100).toFixed(1)) : 0
        };
      });

      return res({
        total_leads, inscrits, tres_interesses,
        taux_conversion: objectif_total > 0 ? Number(((inscrits / objectif_total) * 100).toFixed(1)) : 0,
        taux_closing: tres_interesses > 0 ? Number(((inscrits / tres_interesses) * 100).toFixed(1)) : 0,
        objectif_total,
        progression: objectif_total > 0 ? Math.min(Number(((inscrits / objectif_total) * 100).toFixed(1)), 100) : 0,
        vendeur_stats
      });
    }
    
    if (url === '/ranking') {
      const { data: vendeurs } = await supabase.from('users').select('*').eq('role', 'vendeur');
      const { data: leads } = await supabase.from('leads').select('vendeur_id, status').eq('marathon_id', params.marathon_id);
      // An inactive vendeur (left the company) only shows up in this marathon's
      // ranking if they actually have leads here — otherwise they'd clutter every
      // other course's ranking forever after leaving.
      const vendeurIdsWithLeads = new Set(leads.map(l => l.vendeur_id));
      let ranking = vendeurs.filter(v => v.active !== false || vendeurIdsWithLeads.has(v.id)).map(v => {
        const vl = leads.filter(l => l.vendeur_id === v.id);
        const ins = vl.filter(l => isEnrolled(l)).length;
        const tot = vl.length;
        return {
          vendeur_id: v.id,
          vendeur_name: v.name,
          inscrits: ins,
          total_leads: tot,
          taux_conversion: tot > 0 ? Number(((ins / tot) * 100).toFixed(1)) : 0
        };
      }).sort((a,b) => b.inscrits - a.inscrits);
      return res({ ranking });
    }
    
    if (url === '/reports') {
      let q = supabase.from('leads').select('*').eq('marathon_id', params.marathon_id);
      if (params.vendeur_id) q = q.eq('vendeur_id', params.vendeur_id);
      if (params.start_date && params.end_date) q = q.gte('date', params.start_date).lte('date', params.end_date);
      const { data: leads } = await q.order('date', { ascending: true });
      
      const dailyMap = {};
      leads.forEach(l => {
        const d = l.date || 'unknown';
        if(!dailyMap[d]) dailyMap[d] = { date: d, total: 0, inscrits: 0, tres_interesses: 0 };
        dailyMap[d].total++;
        if(isEnrolled(l)) dailyMap[d].inscrits++;
        else if(l.status === 'Très intéressé') dailyMap[d].tres_interesses++;
      });
      const daily = Object.values(dailyMap).sort((a,b) => a.date > b.date ? 1 : -1);
      
      const { data: vendeurs } = await supabase.from('users').select('*').eq('role', 'vendeur');
      const vendeurMap = Object.fromEntries(vendeurs.map(v => [v.id, v.name]));
      const par_vendeur_map = {};
      leads.forEach(l => {
        const vid = l.vendeur_id;
        if(!par_vendeur_map[vid]) par_vendeur_map[vid] = { vendeur_id: vid, vendeur_name: vendeurMap[vid] || 'Inconnu', total: 0, inscrits: 0, tres_interesses: 0 };
        par_vendeur_map[vid].total++;
        if(isEnrolled(l)) par_vendeur_map[vid].inscrits++;
        else if(l.status === 'Très intéressé') par_vendeur_map[vid].tres_interesses++;
      });
      const par_vendeur = Object.values(par_vendeur_map);
      
      return res({
        daily, par_vendeur,
        total_leads: leads.length,
        total_inscrits: leads.filter(l => isEnrolled(l)).length,
        total_tres_interesses: leads.filter(l => l.status === 'Très intéressé').length
      });
    }
    
    if (url === '/promises') {
      let q = supabase.from('leads').select('*').eq('marathon_id', params.marathon_id).eq('status', 'Très intéressé').not('promise_date', 'is', null).neq('promise_date', '');
      if (params.vendeur_id) q = q.eq('vendeur_id', params.vendeur_id);
      
      const today = new Date().toISOString().split('T')[0];
      if (params.filter_type === 'today') q = q.eq('promise_date', today);
      else if (params.filter_type === 'overdue') q = q.lt('promise_date', today);
      
      const { data } = await q.order('promise_date', { ascending: true });
      return res({ promises: data });
    }

    if (url === '/deletion-requests') {
      const { data } = await supabase.from('deletion_requests').select('*').eq('status', 'pending');
      return res({ requests: data });
    }

    if (url === '/notifications') {
      const { data, error } = await supabase.from('notifications').select('*').eq('vendeur_id', params.vendeur_id).order('created_at', { ascending: false });
      if (error) throw new Error(errMsg(error));
      return res({ notifications: data });
    }

    if (url === '/methodologies') {
      let q = supabase.from('sales_methodologies').select('*').order('formation', { ascending: true });
      if (params.marathon_id) q = q.eq('marathon_id', params.marathon_id);
      const { data, error } = await q;
      if (error) throw new Error(errMsg(error));
      return res({ methodologies: data });
    }

    if (url === '/attendance') {
      // Pédagogie's Présence only ever wants Participant leads (params.status)
      // — the old CRM Présence page still needs both, to promote an Inscrit
      // by marking them present, so the broader default stays for it.
      let leadsQ = supabase.from('leads').select('id, full_name, phone, status').eq('marathon_id', params.marathon_id);
      leadsQ = params.status ? leadsQ.eq('status', params.status) : leadsQ.in('status', ['Inscrit', 'Participant']);
      const { data: leads, error: leadsErr } = await leadsQ.order('full_name', { ascending: true });
      if (leadsErr) throw new Error(leadsErr.message);
      const { data: att, error: attErr } = await supabase.from('attendance').select('lead_id, present, status, reason')
        .eq('marathon_id', params.marathon_id).eq('date', params.date);
      if (attErr) throw new Error(attErr.message);
      const attMap = Object.fromEntries((att || []).map(a => [a.lead_id, a]));

      // Lets Pédagogie's Présence show payment status right next to
      // attendance, instead of someone having to cross-reference the
      // Paiements page separately for the same people.
      const leadIds = (leads || []).map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: payErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (payErr) throw new Error(payErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      const roster = (leads || []).map(l => {
        const a = attMap[l.id];
        const present = a?.present ?? null;
        // Pédagogie's 3-state model (present/absent/absent_motif) reads from
        // the `status` column when it's set, falling back to the plain
        // boolean for rows written before it existed — an old "present" row
        // just shows as "present" here too, nothing to migrate.
        const attendance_status = a?.status || (present === true ? 'present' : 'absent');
        return {
          lead_id: l.id, full_name: l.full_name, phone: l.phone, status: l.status,
          present,
          attendance_status,
          attendance_reason: a?.status === 'absent_motif' ? (a?.reason || '') : '',
          participation_paid: paidByLead[l.id] || 0
        };
      });
      return res({ roster });
    }

    if (url === '/attendance/dates') {
      const { data, error } = await supabase.from('attendance').select('date').eq('marathon_id', params.marathon_id);
      if (error) throw new Error(errMsg(error));
      const dates = [...new Set((data || []).map(d => d.date))].sort((a, b) => b.localeCompare(a));
      return res({ dates });
    }

    if (url === '/attendance/overview') {
      // Cross-reference of attendance (ever showed up at all, i.e. status)
      // and payment for every enrolled lead — unlike /payments, this
      // includes "Inscrit" leads too (never attended), since "paid but not
      // showing up" and "neither paid nor attending" are exactly the
      // combinations this feeds for the admin-facing Présence overview.
      let leadsQ = supabase.from('leads').select('id, full_name, phone, vendeur_id, status')
        .eq('marathon_id', params.marathon_id).in('status', ['Inscrit', 'Participant']);
      if (params.vendeur_id) leadsQ = leadsQ.eq('vendeur_id', params.vendeur_id);
      const { data: leads, error: leadsErr } = await leadsQ.order('full_name', { ascending: true });
      if (leadsErr) throw new Error(leadsErr.message);

      const leadIds = (leads || []).map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: payErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (payErr) throw new Error(payErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      const { data: vendeurs } = await supabase.from('users').select('id, name').eq('role', 'vendeur');
      const vMap = Object.fromEntries((vendeurs || []).map(v => [v.id, v.name]));

      const rows = (leads || []).map(l => ({
        lead_id: l.id, full_name: l.full_name, phone: l.phone,
        vendeur_id: l.vendeur_id, vendeur_name: vMap[l.vendeur_id] || '',
        attended: l.status === 'Participant',
        participation_paid: paidByLead[l.id] || 0
      }));
      return res({ rows });
    }

    if (url === '/pedagogie/extra-dates') {
      const { data, error } = await supabase.from('class_extra_dates').select('*')
        .eq('marathon_id', params.marathon_id).order('date', { ascending: true });
      if (error) throw new Error(errMsg(error));
      return res({ dates: data });
    }

    if (url === '/pedagogie/program-topics') {
      const { data, error } = await supabase.from('program_topics').select('*')
        .eq('marathon_id', params.marathon_id).order('date', { ascending: true });
      if (error) throw new Error(errMsg(error));
      return res({ topics: data });
    }

    if (url === '/pedagogie/attendance-report') {
      const { data: marathon, error: mErr } = await supabase.from('marathons').select('end_date, course_end_date').eq('id', params.marathon_id).single();
      if (mErr) throw new Error(mErr.message);
      const { data: extra, error: exErr } = await supabase.from('class_extra_dates').select('date').eq('marathon_id', params.marathon_id);
      if (exErr) throw new Error(exErr.message);
      const today = new Date().toISOString().split('T')[0];
      const weekend = weekendDatesBetween(marathon?.end_date, marathon?.course_end_date);
      // Only sessions that already happened count toward the report — a
      // student can't be faulted for not attending a class that hasn't occurred yet.
      const sessionDates = [...new Set([...weekend, ...(extra || []).map(e => e.date)])].filter(d => d <= today).sort();

      const { data: leads, error: lErr } = await supabase.from('leads').select('id, full_name')
        .eq('marathon_id', params.marathon_id).in('status', ['Inscrit', 'Participant']).order('full_name', { ascending: true });
      if (lErr) throw new Error(lErr.message);

      let attendance = [];
      if (sessionDates.length > 0) {
        const { data: att, error: attErr } = await supabase.from('attendance').select('lead_id, date, present')
          .eq('marathon_id', params.marathon_id).in('date', sessionDates);
        if (attErr) throw new Error(attErr.message);
        attendance = att || [];
      }

      const presentSet = new Set(attendance.filter(a => a.present === true).map(a => `${a.lead_id}|${a.date}`));
      const totalSessions = sessionDates.length;
      const rows = (leads || []).map(l => {
        const absences = sessionDates.filter(d => !presentSet.has(`${l.id}|${d}`));
        const present_count = totalSessions - absences.length;
        return {
          lead_id: l.id, full_name: l.full_name,
          present_count, total_sessions: totalSessions,
          attendance_rate: totalSessions > 0 ? Math.round((present_count / totalSessions) * 100) : 0,
          absences
        };
      });

      return res({ session_dates: sessionDates, rows });
    }

    if (url === '/payments/summary') {
      // Powers the "Paiement & Commission" report: how many enrolled, how many
      // actually showed up (Participant), and — of those — the payment table plus
      // per-lead amounts, all in one call instead of stitching several together.
      let leadsQ = supabase.from('leads').select('id, full_name, vendeur_id, status')
        .eq('marathon_id', params.marathon_id).in('status', ['Inscrit', 'Participant']);
      if (params.vendeur_id) leadsQ = leadsQ.eq('vendeur_id', params.vendeur_id);
      const { data: leads, error: leadsErr } = await leadsQ;
      if (leadsErr) throw new Error(leadsErr.message);

      const total_inscrits = (leads || []).length;
      const participantLeads = (leads || []).filter(l => l.status === 'Participant');

      const { data: vendeurs } = await supabase.from('users').select('id, name').eq('role', 'vendeur');
      const vMap = Object.fromEntries((vendeurs || []).map(v => [v.id, v.name]));

      const leadIds = participantLeads.map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: payErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (payErr) throw new Error(payErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      const rows = participantLeads
        .map(l => ({
          lead_id: l.id, full_name: l.full_name, vendeur_id: l.vendeur_id,
          vendeur_name: vMap[l.vendeur_id] || 'N/A',
          participation_paid: paidByLead[l.id] || 0
        }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));

      // Full roster for the "complete list" export: every Inscrit/Participant, with
      // the registration fee (automatic for anyone enrolled) alongside whatever
      // participation they've paid — unlike `rows` above, this isn't limited to
      // people who've actually shown up yet.
      const INSCRIPTION_FEE = 1000;
      const all_rows = (leads || [])
        .map(l => {
          const participation_paid = paidByLead[l.id] || 0;
          return {
            lead_id: l.id, full_name: l.full_name, vendeur_id: l.vendeur_id,
            vendeur_name: vMap[l.vendeur_id] || 'N/A', status: l.status,
            inscription_fee: INSCRIPTION_FEE,
            participation_paid,
            total: INSCRIPTION_FEE + participation_paid
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name));

      return res({ total_inscrits, total_participants: participantLeads.length, rows, all_rows });
    }

    if (url === '/payments') {
      // Only people actually marked present in Présence (status Participant) are
      // tracked here — someone still just "Inscrit" hasn't shown up yet, so there's
      // nothing to bill or count for them until attendance promotes them.
      let leadsQ = supabase.from('leads').select('id, full_name, phone, vendeur_id')
        .eq('marathon_id', params.marathon_id).eq('status', 'Participant').order('full_name', { ascending: true });
      if (params.vendeur_id) leadsQ = leadsQ.eq('vendeur_id', params.vendeur_id);
      const { data: leads, error: leadsErr } = await leadsQ;
      if (leadsErr) throw new Error(leadsErr.message);

      const leadIds = (leads || []).map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: payErr } = await supabase.from('payments').select('*')
          .in('lead_id', leadIds).order('created_at', { ascending: true });
        if (payErr) throw new Error(payErr.message);
        payments = pay || [];
      }
      const byLead = {};
      for (const p of payments) {
        (byLead[p.lead_id] = byLead[p.lead_id] || []).push(p);
      }

      // The 2 most recent class sessions, so a payment card can show at a
      // glance whether someone who hasn't paid is also skipping class —
      // the same cross-reference as the Présence report, just read from
      // the payment side instead.
      const { data: marathon } = await supabase.from('marathons').select('end_date, course_end_date').eq('id', params.marathon_id).single();
      const { data: extra } = await supabase.from('class_extra_dates').select('date').eq('marathon_id', params.marathon_id);
      const today = new Date().toISOString().split('T')[0];
      const weekend = weekendDatesBetween(marathon?.end_date, marathon?.course_end_date);
      const sessionDates = [...new Set([...weekend, ...(extra || []).map(e => e.date)])].filter(d => d <= today).sort();
      const recentDates = sessionDates.slice(-2);

      let presentSet = new Set();
      if (recentDates.length > 0 && leadIds.length > 0) {
        const { data: att } = await supabase.from('attendance').select('lead_id, date, present')
          .eq('marathon_id', params.marathon_id).in('date', recentDates).in('lead_id', leadIds);
        presentSet = new Set((att || []).filter(a => a.present === true).map(a => `${a.lead_id}|${a.date}`));
      }

      const rows = (leads || []).map(l => {
        const entries = byLead[l.id] || [];
        const participation_paid = entries.reduce((s, e) => s + Number(e.amount), 0);
        const recent_attendance = recentDates.map(date => ({ date, present: presentSet.has(`${l.id}|${date}`) })).reverse();
        return {
          lead_id: l.id, full_name: l.full_name, phone: l.phone, vendeur_id: l.vendeur_id,
          participation_paid, payments: entries, recent_attendance
        };
      });
      return res({ rows });
    }

    if (url === '/commissions') {
      const { data: marathon, error: mErr } = await supabase.from('marathons').select('formation, participation_fee').eq('id', params.marathon_id).single();
      if (mErr) throw new Error(mErr.message);
      // Rolling Door (and any other formation excluded from the operational
      // modules) never counts toward commission, even if reached directly —
      // the marathon picker already keeps it out of normal use.
      if (COMMISSION_EXCLUDED_FORMATIONS.includes(marathon?.formation)) {
        return res({ vendors: [], participation_fee: 0 });
      }
      const limit = Number(marathon?.participation_fee || 0);

      // Inscription commission is earned the moment someone enrolls — the
      // 1000 HTG inscription fee is charged automatically and never partial,
      // so every Inscrit/Participant lead counts for it, whether or not they
      // ever pay participation. Participation commission is a separate,
      // stricter rule: it only counts once that fee is paid in full; leads
      // still short of that only feed the "potential" (missing) figure.
      let leadsQ = supabase.from('leads').select('id, vendeur_id, status')
        .eq('marathon_id', params.marathon_id).in('status', ['Inscrit', 'Participant']);
      if (params.vendeur_id) leadsQ = leadsQ.eq('vendeur_id', params.vendeur_id);
      const { data: leads, error: lErr } = await leadsQ;
      if (lErr) throw new Error(lErr.message);

      const participantLeads = (leads || []).filter(l => l.status === 'Participant');
      const leadIds = participantLeads.map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: pErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (pErr) throw new Error(pErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      const { data: vendeurs } = await supabase.from('users').select('id, name').eq('role', 'vendeur');
      const vMap = Object.fromEntries((vendeurs || []).map(v => [v.id, v.name]));

      const byVendor = {};
      const getVendor = (vendeur_id) => {
        if (!byVendor[vendeur_id]) {
          byVendor[vendeur_id] = { vendeur_id, vendeur_name: vMap[vendeur_id] || 'N/A', inscritCount: 0, fullCount: 0, pendingCount: 0 };
        }
        return byVendor[vendeur_id];
      };
      for (const l of (leads || [])) getVendor(l.vendeur_id).inscritCount++;
      for (const l of participantLeads) {
        const paid = paidByLead[l.id] || 0;
        const fullyPaid = limit > 0 && paid >= limit;
        if (fullyPaid) getVendor(l.vendeur_id).fullCount++;
        else getVendor(l.vendeur_id).pendingCount++;
      }

      // A vendeur can be excluded from a specific marathon's commission
      // (temporary, per-course call — e.g. a course they shouldn't be
      // credited for right now) without touching their leads or their
      // commission on any other course.
      const { data: exclusionRows, error: exErr } = await supabase.from('commission_exclusions').select('vendeur_id').eq('marathon_id', params.marathon_id);
      if (exErr) throw new Error(exErr.message);
      const excludedVendeurIds = new Set((exclusionRows || []).map(r => r.vendeur_id));

      const INSCRIPTION_FEE = 1000, INSCRIPTION_RATE = 0.15, PARTICIPATION_RATE = 0.05;
      const vendors = Object.values(byVendor).map(v => {
        const excluded = excludedVendeurIds.has(v.vendeur_id);
        const inscription_commission = excluded ? 0 : v.inscritCount * INSCRIPTION_FEE * INSCRIPTION_RATE;
        const participation_commission = excluded ? 0 : v.fullCount * limit * PARTICIPATION_RATE;
        const potential_commission = excluded ? 0 : v.pendingCount * limit * PARTICIPATION_RATE;
        return {
          vendeur_id: v.vendeur_id, vendeur_name: v.vendeur_name,
          full_count: v.fullCount, pending_count: v.pendingCount,
          inscription_commission, participation_commission,
          total_commission: inscription_commission + participation_commission,
          potential_commission, excluded
        };
      }).sort((a, b) => b.total_commission - a.total_commission);

      return res({ vendors, participation_fee: limit });
    }

    if (url === '/commissions/total') {
      // The payroll total (fixe + commission) is per person, not per course —
      // sums the same commission rule as /commissions across every marathon
      // this vendeur has leads in, regardless of which one is currently open
      // in the Paiement & Commission screen. Also breaks the sum down by
      // marathon, so it's clear which course contributed what. Inscription
      // commission counts for every Inscrit/Participant lead (the inscription
      // fee is always paid in full, automatically) — participation commission
      // still only counts once that fee is paid in full.
      if (!params.vendeur_id) throw new Error('vendeur_id requis');

      // Whatever the admin has already marked paid out (commission_payments)
      // is subtracted from the running total, regardless of which marathons
      // it came from — payroll is a lump sum per person, not tracked lead by
      // lead, so this is the only place that knows what's still outstanding.
      const { data: paidRows, error: paidErr } = await supabase.from('commission_payments').select('amount').eq('vendeur_id', params.vendeur_id);
      if (paidErr) throw new Error(paidErr.message);
      const already_paid = (paidRows || []).reduce((s, r) => s + Number(r.amount || 0), 0);

      const { data: rawLeads, error: lErr } = await supabase.from('leads').select('id, marathon_id, status')
        .eq('vendeur_id', params.vendeur_id).in('status', ['Inscrit', 'Participant']);
      if (lErr) throw new Error(lErr.message);
      if (!rawLeads || rawLeads.length === 0) {
        return res({ total_commission: Math.max(0 - already_paid, 0), gross_commission: 0, already_paid, breakdown: [] });
      }

      const rawMarathonIds = [...new Set(rawLeads.map(l => l.marathon_id))];
      const { data: rawMarathons, error: mErr } = await supabase.from('marathons').select('id, name, formation, participation_fee').in('id', rawMarathonIds);
      if (mErr) throw new Error(mErr.message);
      // Rolling Door (and any other formation excluded from the operational
      // modules) stays fully usable in the CRM, but never counts toward
      // commission or payroll — same exclusion as the marathon picker itself.
      const marathons = (rawMarathons || []).filter(m => !COMMISSION_EXCLUDED_FORMATIONS.includes(m.formation));
      const marathonById = Object.fromEntries(marathons.map(m => [m.id, m]));
      const leads = rawLeads.filter(l => marathonById[l.marathon_id]);
      if (leads.length === 0) {
        return res({ total_commission: Math.max(0 - already_paid, 0), gross_commission: 0, already_paid, breakdown: [] });
      }

      const participantLeads = leads.filter(l => l.status === 'Participant');
      const leadIds = participantLeads.map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: pErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (pErr) throw new Error(pErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      // Per-vendeur, per-marathon exclusion (see /commissions) — a course
      // still shows up in the breakdown below (so it's clear what it would
      // have been worth) but contributes nothing to gross_commission.
      const { data: exclusionRows, error: exErr } = await supabase.from('commission_exclusions').select('marathon_id').eq('vendeur_id', params.vendeur_id);
      if (exErr) throw new Error(exErr.message);
      const excludedMarathonIds = new Set((exclusionRows || []).map(r => r.marathon_id));

      const INSCRIPTION_FEE = 1000, INSCRIPTION_RATE = 0.15, PARTICIPATION_RATE = 0.05;
      const commissionByMarathon = {};
      const addCommission = (marathon_id, amount) => {
        commissionByMarathon[marathon_id] = (commissionByMarathon[marathon_id] || 0) + amount;
      };
      for (const l of leads) addCommission(l.marathon_id, INSCRIPTION_FEE * INSCRIPTION_RATE);
      for (const l of participantLeads) {
        const feeLimit = Number(marathonById[l.marathon_id]?.participation_fee || 0);
        const paid = paidByLead[l.id] || 0;
        if (feeLimit > 0 && paid >= feeLimit) addCommission(l.marathon_id, feeLimit * PARTICIPATION_RATE);
      }
      const breakdown = Object.entries(commissionByMarathon)
        .map(([marathon_id, commission]) => ({ marathon_id, marathon_name: marathonById[marathon_id]?.name || 'N/A', commission, excluded: excludedMarathonIds.has(marathon_id) }))
        .sort((a, b) => b.commission - a.commission);
      const gross_commission = breakdown.filter(b => !b.excluded).reduce((s, b) => s + b.commission, 0);
      // Never goes negative — if more has been marked paid than is currently
      // owed (e.g. a marathon's payments were corrected downward after the
      // fact), the vendeur simply owes nothing further for now.
      const total_commission = Math.max(gross_commission - already_paid, 0);
      return res({ total_commission, gross_commission, already_paid, breakdown });
    }

    if (url === '/commissions/history') {
      if (!params.vendeur_id) throw new Error('vendeur_id requis');
      const { data, error } = await supabase.from('commission_payments').select('*')
        .eq('vendeur_id', params.vendeur_id).order('month', { ascending: false });
      if (error) throw new Error(errMsg(error));
      return res({ history: data || [] });
    }

    if (url === '/finance/overview') {
      const { data: marathon, error: mErr } = await supabase.from('marathons').select('*').eq('id', params.marathon_id).single();
      if (mErr) throw new Error(mErr.message);
      const limit = Number(marathon?.participation_fee || 0);

      const { data: leads, error: lErr } = await supabase.from('leads').select('id, status')
        .eq('marathon_id', params.marathon_id).in('status', ['Inscrit', 'Participant']);
      if (lErr) throw new Error(lErr.message);

      const total_inscrits = (leads || []).length;
      const participantLeads = (leads || []).filter(l => l.status === 'Participant');
      const total_participants = participantLeads.length;

      const leadIds = participantLeads.map(l => l.id);
      let payments = [];
      if (leadIds.length > 0) {
        const { data: pay, error: pErr } = await supabase.from('payments').select('lead_id, amount').in('lead_id', leadIds);
        if (pErr) throw new Error(pErr.message);
        payments = pay || [];
      }
      const paidByLead = {};
      for (const p of payments) paidByLead[p.lead_id] = (paidByLead[p.lead_id] || 0) + Number(p.amount);

      const INSCRIPTION_FEE = 1000;
      const inscription_revenue = total_inscrits * INSCRIPTION_FEE;
      // Revenue counts every HTG actually collected, including partial
      // participation payments — this is real cash in hand, unlike commission
      // (which only counts a lead once their participation is paid in full).
      const participation_revenue = Object.values(paidByLead).reduce((s, v) => s + v, 0);

      let complete = 0, partial = 0, none = 0;
      for (const l of participantLeads) {
        const paid = paidByLead[l.id] || 0;
        if (paid <= 0) none++;
        else if (limit > 0 && paid >= limit) complete++;
        else partial++;
      }

      return res({
        marathon,
        total_inscrits, total_participants,
        inscription_revenue, participation_revenue,
        total_revenue: inscription_revenue + participation_revenue,
        payment_status: { complete, partial, none },
        participation_fee: limit
      });
    }

    if (url === '/expenses') {
      // Recurring fixed expenses (salaries, rent...) — not tied to any
      // marathon, feeds the Finance module's own cash-flow/forecast view
      // instead of a course's revenue.
      const { data, error } = await supabase.from('expenses').select('*').order('category').order('label');
      if (error) throw new Error(errMsg(error));
      return res({ expenses: data || [] });
    }

    if (url === '/cursos') {
      // Catalog of default price/duration/weekly hours per formation —
      // feeds marathon creation defaults and (later) professor hourly pay.
      const { data, error } = await supabase.from('cursos').select('*').order('formation');
      if (error) throw new Error(errMsg(error));
      return res({ cursos: data || [] });
    }

    if (url === '/tasks') {
      // Everyone only ever asks for their own tasks (assigned_to) except a
      // task manager's oversight views, which ask for everything or a status
      // slice — enforced client-side same as the rest of this app.
      let q = supabase.from('tasks').select('*');
      if (params.assigned_to) q = q.eq('assigned_to', params.assigned_to);
      if (params.status) q = q.eq('status', params.status);
      const { data, error } = await q.order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false });
      if (error) throw new Error(errMsg(error));
      return res({ tasks: data || [] });
    }

    if (url === '/documents') {
      // The admin-curated library (contracts, flyers, formalization papers...)
      // — a task's own private upload (scope 'task') never shows up here,
      // only in that one task's attachments.
      const { data, error } = await supabase.from('documents').select('*').eq('scope', 'library').order('created_at', { ascending: false });
      if (error) throw new Error(errMsg(error));
      return res({ documents: data || [] });
    }

    if (url === '/document-shares') {
      // Embeds the document itself so "Partagés avec moi" never needs a
      // second round trip to show what was actually shared.
      let q = supabase.from('document_shares').select('*, documents(*)');
      if (params.shared_with) q = q.eq('shared_with', params.shared_with);
      const { data, error } = await q.order('created_at', { ascending: false });
      if (error) throw new Error(errMsg(error));
      return res({ shares: data || [] });
    }

    if (url === '/task-attachments') {
      // Used both scoped to one task and in bulk (TasksPage groups every
      // attachment by task_id client-side instead of firing one query per
      // visible task). A bulk fetch for a non-manager is further scoped to
      // only the tasks assigned to them (params.assigned_to) — mirrors how
      // /tasks itself is already scoped, so someone's task submission is
      // never sent to another regular employee's browser.
      let q = supabase.from('task_attachments').select('*, documents(*)');
      if (params.task_id) q = q.eq('task_id', params.task_id);
      if (params.assigned_to) {
        const { data: myTasks, error: myTasksErr } = await supabase.from('tasks').select('id').eq('assigned_to', params.assigned_to);
        if (myTasksErr) throw new Error(myTasksErr.message);
        const ids = (myTasks || []).map(t => t.id);
        q = q.in('task_id', ids.length > 0 ? ids : ['00000000-0000-0000-0000-000000000000']);
      }
      const { data, error } = await q.order('created_at', { ascending: true });
      if (error) throw new Error(errMsg(error));
      let attachments = data || [];
      // The manager's bulk view (no task_id/assigned_to filter, i.e. "every
      // attachment there is") also needs to say which task and whose it is —
      // Documents' "Partagés avec moi" tab lists every task-scoped upload
      // there so an ADM never has to go hunt inside each task individually.
      if (!params.task_id && !params.assigned_to && attachments.length > 0) {
        const taskIds = [...new Set(attachments.map(a => a.task_id))];
        const { data: taskRows } = await supabase.from('tasks').select('id, title, assigned_to_name').in('id', taskIds);
        const taskMap = Object.fromEntries((taskRows || []).map(t => [t.id, t]));
        attachments = attachments.map(a => ({ ...a, task: taskMap[a.task_id] || null }));
      }
      return res({ attachments });
    }

    if (url === '/expenses/entries') {
      // Per-month confirmation: some months a given expense (e.g. an hourly
      // salary, or someone who didn't work that month) doesn't actually get
      // paid, or gets paid a different amount than its usual template value —
      // this is the record of what was actually decided for one given month.
      if (!params.month) throw new Error('Mois requis');
      const { data, error } = await supabase.from('expense_entries').select('*').eq('month', params.month);
      if (error) throw new Error(errMsg(error));
      return res({ entries: data || [] });
    }

    if (url === '/cash/summary') {
      // Real treasury: a manual opening balance (set once, the day the
      // school started actually tracking cash) plus every revenue/expense
      // movement recorded since — never recomputed retroactively from
      // historical data, which predates and doesn't match this ledger.
      const { data: entries, error } = await supabase.from('cash_ledger').select('*')
        .order('entry_date', { ascending: true }).order('created_at', { ascending: true });
      if (error) throw new Error(errMsg(error));
      const list = entries || [];
      const balance = list.reduce((s, e) => s + Number(e.amount), 0);
      const opening = list.find(e => e.type === 'opening_balance');
      return res({ balance, opening_balance: opening?.amount || 0, opening_date: opening?.entry_date || null, entries: list });
    }

    console.warn("Unmocked GET", url);
    return res({});
  },
  
  post: async (url, payload = {}) => {
    if (url === '/auth/login') {
      const { data } = await supabase.from('users').select('*').eq('code', payload.code).single();
      if (!data) throw new Error("Code invalide");
      if (data.active === false) throw new Error("Compte désactivé");
      return res({ token: 'fake-jwt', user: data });
    }
    if (url === '/users') {
      const { data, error } = await supabase.from('users').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ user: data });
    }
    if (url === '/expenses') {
      const { data, error } = await supabase.from('expenses').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ expense: data });
    }
    if (url === '/cursos') {
      const { data, error } = await supabase.from('cursos').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ curso: data });
    }
    if (url === '/tasks') {
      const { data, error } = await supabase.from('tasks').insert({ ...payload, id: uuidv4(), status: 'pending' }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ task: data });
    }
    if (url === '/documents') {
      const { data, error } = await supabase.from('documents').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ document: data });
    }
    if (url === '/document-shares') {
      // One row per recipient, so each person's own "seen" state (and badge)
      // is independent even when the same document was shared with several
      // people at once.
      const { document_id, recipients, note, shared_by, shared_by_name } = payload;
      if (!document_id || !recipients?.length) throw new Error('Document et destinataire(s) requis');
      const rows = recipients.map(r => ({
        id: uuidv4(), document_id, shared_with: r.id, shared_with_name: r.name,
        shared_by, shared_by_name, note: note || null,
      }));
      const { data, error } = await supabase.from('document_shares').insert(rows).select();
      if (error) throw new Error(errMsg(error));
      return res({ shares: data });
    }
    if (url === '/document-shares/mark-seen') {
      const { user_id } = payload;
      if (!user_id) throw new Error('Utilisateur requis');
      const { error } = await supabase.from('document_shares').update({ seen_at: new Date().toISOString() }).eq('shared_with', user_id).is('seen_at', null);
      if (error) throw new Error(errMsg(error));
      return res({ message: 'ok' });
    }
    if (url === '/task-attachments') {
      const { task_id, document_id } = payload;
      if (!task_id || !document_id) throw new Error('Tâche et document requis');
      const { data, error } = await supabase.from('task_attachments').insert({ id: uuidv4(), task_id, document_id }).select('*, documents(*)').single();
      if (error) throw new Error(errMsg(error));
      return res({ attachment: data });
    }
    if (url === '/cash/expenses') {
      // A one-off cost (printing, a material purchase...) isn't a recurring
      // template to confirm every month — it's money that already left the
      // register once, so it's logged straight as a ledger movement instead
      // of going through the expenses/expense_entries machinery.
      const { category, label, amount, entry_date } = payload;
      if (!category || !label) throw new Error('Catégorie et description requises');
      const amt = Number(amount);
      if (!amt || amt <= 0) throw new Error('Montant invalide');
      const { data, error } = await supabase.from('cash_ledger').insert({
        id: uuidv4(), type: 'expense', category, description: label,
        amount: -amt, entry_date: entry_date || new Date().toISOString().split('T')[0]
      }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ entry: data });
    }
    if (url === '/expenses/entries') {
      const { expense_id, month, amount, confirmed } = payload;
      if (!expense_id || !month) throw new Error('Dépense et mois requis');
      const { data, error } = await supabase.from('expense_entries')
        .upsert({ expense_id, month, amount: Number(amount) || 0, confirmed: confirmed !== false }, { onConflict: 'expense_id,month' })
        .select().single();
      if (error) throw new Error(errMsg(error));

      // Mirrors this confirmation into the cash ledger — upserted by
      // expense_entry_id so re-confirming (e.g. correcting the amount) moves
      // the same movement instead of stacking a new one. "Ne paie pas ce
      // mois" (confirmed: false) or an amount of 0 means no cash actually
      // moved, so any previous ledger line for it is removed instead.
      if (data.confirmed && Number(data.amount) > 0) {
        const { data: expense } = await supabase.from('expenses').select('category, label').eq('id', expense_id).single();
        await supabase.from('cash_ledger').upsert({
          id: uuidv4(), type: 'expense', category: expense?.category || 'Dépense',
          description: expense?.label || 'Dépense', amount: -Number(data.amount),
          expense_entry_id: data.id
        }, { onConflict: 'expense_entry_id' });
      } else {
        await supabase.from('cash_ledger').delete().eq('expense_entry_id', data.id);
      }
      return res({ entry: data });
    }
    if (url === '/commissions/mark-paid') {
      const { vendeur_id, month, amount, created_by } = payload;
      if (!vendeur_id || !month) throw new Error('Vendeur et mois requis');
      const value = Number(amount);
      if (!value || value <= 0) throw new Error('Montant invalide');
      const { data, error } = await supabase.from('commission_payments')
        .insert({ id: uuidv4(), vendeur_id, month, amount: value, created_by: created_by || null })
        .select().single();
      if (error) throw new Error(errMsg(error));
      return res({ payment: data });
    }
    if (url === '/commissions/toggle-exclusion') {
      const { vendeur_id, marathon_id, excluded } = payload;
      if (!vendeur_id || !marathon_id) throw new Error('Vendeur et cours requis');
      if (excluded) {
        const { error } = await supabase.from('commission_exclusions').upsert({ vendeur_id, marathon_id }, { onConflict: 'vendeur_id,marathon_id' });
        if (error) throw new Error(errMsg(error));
      } else {
        const { error } = await supabase.from('commission_exclusions').delete().eq('vendeur_id', vendeur_id).eq('marathon_id', marathon_id);
        if (error) throw new Error(errMsg(error));
      }
      return res({ message: 'ok' });
    }
    if (url === '/marathons') {
      const { data } = await supabase.from('marathons').insert({ ...payload, id: uuidv4() }).select().single();
      return res({ marathon: data });
    }
    if (url === '/leads') {
      const { data, error } = await supabase.from('leads').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      if (isEnrolled(data)) {
        await supabase.from('cash_ledger').insert({
          id: uuidv4(), type: 'revenue', category: 'inscription',
          description: `Inscription - ${data.full_name}`, amount: 1000, lead_id: data.id, marathon_id: data.marathon_id
        });
      }
      return res({ lead: data });
    }
    if (url.match(/^\/deletion-requests\/([^/]+)\/approve$/)) {
      const reqId = url.split('/')[2];
      const { data: dReq } = await supabase.from('deletion_requests').select('*').eq('id', reqId).single();
      if(dReq) {
        await supabase.from('leads').delete().eq('id', dReq.lead_id);
        await supabase.from('deletion_requests').update({ status: 'approved' }).eq('id', reqId);
      }
      return res({ message: 'Suppression approuvée' });
    }
    if (url.match(/^\/deletion-requests\/([^/]+)\/reject$/)) {
      const reqId = url.split('/')[2];
      await supabase.from('deletion_requests').update({ status: 'rejected' }).eq('id', reqId);
      return res({ message: 'Suppression rejetée' });
    }

    if (url === '/leads/bulk-redistribute') {
      const { source_marathon_id, target_marathon_id, exclude_status, allocations } = payload;

      let q = supabase.from('leads').select('*').eq('marathon_id', source_marathon_id);
      if (exclude_status) q = q.neq('status', exclude_status);
      const { data: candidates } = await q;

      const totalRequested = allocations.reduce((sum, a) => sum + a.quantity, 0);
      if (totalRequested > candidates.length) {
        throw new Error(`Apenas ${candidates.length} lead(s) disponível(is), mas ${totalRequested} foram solicitados`);
      }

      const { data: sourceMarathon } = await supabase.from('marathons').select('*').eq('id', source_marathon_id).single();
      const { data: targetMarathon } = await supabase.from('marathons').select('*').eq('id', target_marathon_id).single();

      const shuffled = [...candidates].sort(() => Math.random() - 0.5);
      const today = new Date().toISOString().split('T')[0];

      let cursor = 0;
      let movedCount = 0;
      for (const { vendeur_id, quantity } of allocations) {
        const chunk = shuffled.slice(cursor, cursor + quantity);
        cursor += quantity;
        for (const lead of chunk) {
          const note = `Realocado da maratona "${sourceMarathon?.name || ''}" em ${today}`;
          const comments = lead.comments ? `${lead.comments}\n${note}` : note;
          await supabase.from('leads').update({
            marathon_id: target_marathon_id,
            vendeur_id,
            formation: targetMarathon?.formation,
            status: 'Potentiel',
            comments
          }).eq('id', lead.id);
          movedCount++;
        }
      }
      return res({ moved: movedCount });
    }

    if (url === '/leads/bulk-move') {
      // Unlike bulk-redistribute (random picks, quantity per vendeur), this
      // moves exact leads the admin hand-picked — vendeur and status stay
      // untouched, only the marathon (and formation, to match it) changes.
      const { lead_ids, target_marathon_id } = payload;
      if (!lead_ids || lead_ids.length === 0) throw new Error('Aucun lead sélectionné');
      if (!target_marathon_id) throw new Error('Marathon de destination requis');
      const { data: sourceLeads, error: lErr } = await supabase.from('leads').select('id, marathon_id, comments').in('id', lead_ids);
      if (lErr) throw new Error(errMsg(lErr));
      const { data: targetMarathon, error: mErr } = await supabase.from('marathons').select('*').eq('id', target_marathon_id).single();
      if (mErr) throw new Error(errMsg(mErr));
      const { data: sourceMarathon } = await supabase.from('marathons').select('name').eq('id', sourceLeads[0]?.marathon_id).single();
      const today = new Date().toISOString().split('T')[0];
      let movedCount = 0;
      for (const lead of sourceLeads || []) {
        const note = `Transféré de la maratona "${sourceMarathon?.name || ''}" en ${today}`;
        const comments = lead.comments ? `${lead.comments}\n${note}` : note;
        const { error } = await supabase.from('leads').update({
          marathon_id: target_marathon_id,
          formation: targetMarathon?.formation,
          comments,
          tag: 'ANSYEN ENTERESE'
        }).eq('id', lead.id);
        if (error) throw new Error(errMsg(error));
        movedCount++;
      }
      return res({ moved: movedCount });
    }

    if (url === '/notifications') {
      const { data, error } = await supabase.from('notifications').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ notification: data });
    }

    if (url === '/methodologies') {
      const { data, error } = await supabase.from('sales_methodologies').insert({ ...payload, id: uuidv4() }).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ methodology: data });
    }

    if (url === '/methodologies/push') {
      // Copies exactly one méthodologie — the admin now picks which one from
      // the list, rather than every méthodologie on the source marathon.
      const { methodology_id, target_marathon_id } = payload;
      const { data: method, error: methErr } = await supabase.from('sales_methodologies').select('*').eq('id', methodology_id).single();
      if (methErr) throw new Error(errMsg(methErr));
      const { data: sourceMar, error: sErr } = await supabase.from('marathons').select('formation').eq('id', method.marathon_id).single();
      if (sErr) throw new Error(errMsg(sErr));
      const { data: targetMar, error: tErr } = await supabase.from('marathons').select('formation').eq('id', target_marathon_id).single();
      if (tErr) throw new Error(errMsg(tErr));
      // Methodology content is written per formation (course) — pushing it to a
      // marathon of a different course wouldn't make sense, so this is enforced
      // here too rather than trusted to the dropdown only showing valid targets.
      if (sourceMar.formation !== targetMar.formation) throw new Error('Les marathons doivent être du même cours');

      // Insert a fresh copy rather than moving/linking the row, so the target
      // marathon's methodologie is immediately and independently editable —
      // editing it afterwards never touches the source marathon's content.
      const { error: insErr } = await supabase.from('sales_methodologies').insert({
        id: uuidv4(),
        marathon_id: target_marathon_id,
        formation: targetMar.formation,
        title: method.title,
        body: method.body,
        objections: method.objections
      });
      if (insErr) throw new Error(errMsg(insErr));
      return res({ copied: 1 });
    }

    if (url === '/attendance/mark') {
      const { marathon_id, lead_id, date, present, attendance_status, reason, skip_status_update } = payload;
      // Pédagogie's 3-state model resolves its own boolean here so every
      // other reader of `attendance.present` (the CRM Présence page, the
      // attendance report) keeps working unchanged — "absent avec motif" is
      // still, simply, not present.
      const resolvedPresent = attendance_status ? attendance_status === 'present' : present;
      const resolvedReason = attendance_status === 'absent_motif' ? (reason || null) : null;
      const { data: existing, error: findErr } = await supabase.from('attendance').select('id')
        .eq('marathon_id', marathon_id).eq('lead_id', lead_id).eq('date', date).maybeSingle();
      if (findErr) throw new Error(findErr.message);
      if (existing) {
        const { error } = await supabase.from('attendance').update({
          present: resolvedPresent, status: attendance_status || null, reason: resolvedReason, updated_at: new Date().toISOString()
        }).eq('id', existing.id);
        if (error) throw new Error(errMsg(error));
      } else {
        const { error } = await supabase.from('attendance').insert({
          id: uuidv4(), marathon_id, lead_id, date, present: resolvedPresent, status: attendance_status || null, reason: resolvedReason
        });
        if (error) throw new Error(errMsg(error));
      }
      // Business rule: showing up for a session promotes an enrolled lead to Participant.
      // Unmarking reverts them back to Inscrit, but only if this was their last remaining
      // present day for this marathon — someone who attended other days stays a Participant.
      // Pédagogie's Présence only ever lists Participants already, and status changes there
      // belong on the Leads page instead, so it passes skip_status_update to opt out.
      if (skip_status_update) return res({ message: 'ok' });
      if (resolvedPresent) {
        const { data: lead } = await supabase.from('leads').select('status').eq('id', lead_id).single();
        if (lead?.status === 'Inscrit') {
          await supabase.from('leads').update({ status: 'Participant' }).eq('id', lead_id);
        }
      } else {
        const { data: stillPresent } = await supabase.from('attendance').select('id')
          .eq('marathon_id', marathon_id).eq('lead_id', lead_id).eq('present', true).limit(1);
        if (!stillPresent || stillPresent.length === 0) {
          const { data: lead } = await supabase.from('leads').select('status').eq('id', lead_id).single();
          if (lead?.status === 'Participant') {
            await supabase.from('leads').update({ status: 'Inscrit' }).eq('id', lead_id);
          }
        }
      }
      return res({ message: 'ok' });
    }

    if (url === '/pedagogie/extra-dates') {
      const { marathon_id, date, label } = payload;
      if (!marathon_id || !date) throw new Error('Marathon et date requis');
      const { data, error } = await supabase.from('class_extra_dates')
        .insert({ id: uuidv4(), marathon_id, date, label: label || null }).select().single();
      if (error) {
        if (error.code === '23505') throw new Error('Cette date existe déjà pour ce cours');
        throw new Error(errMsg(error));
      }
      return res({ extra_date: data });
    }

    if (url === '/pedagogie/program-topics/generate') {
      const { marathon_id } = payload;
      const { data: marathon, error: mErr } = await supabase.from('marathons').select('formation, end_date, course_end_date').eq('id', marathon_id).single();
      if (mErr) throw new Error(mErr.message);
      const template = PROGRAM_TEMPLATES[marathon.formation];
      if (!template) throw new Error(`Aucun modèle de programme pour la formation "${marathon.formation}"`);
      const dates = weekendDatesBetween(marathon.end_date, marathon.course_end_date);
      if (dates.length === 0) throw new Error("Définissez d'abord la fin des inscriptions et la fin du cours");

      const { data: existing, error: exErr } = await supabase.from('program_topics').select('date').eq('marathon_id', marathon_id);
      if (exErr) throw new Error(exErr.message);
      const existingDates = new Set((existing || []).map(e => e.date));

      // Only fills in gaps — never overwrites a topic already generated, since
      // it may carry edits or a completion mark the professor already made.
      const toInsert = [];
      for (let i = 0; i < Math.min(dates.length, template.length); i++) {
        if (!existingDates.has(dates[i])) {
          toInsert.push({ id: uuidv4(), marathon_id, date: dates[i], title: template[i].title, completed: false });
        }
      }
      if (toInsert.length > 0) {
        const { error: insErr } = await supabase.from('program_topics').insert(toInsert);
        if (insErr) throw new Error(insErr.message);
      }
      return res({ inserted: toInsert.length });
    }

    if (url === '/payments') {
      const { lead_id, marathon_id, amount, created_by, created_by_name } = payload;
      const requested = Number(amount);
      if (!requested || requested <= 0) throw new Error('Montant invalide');

      const { data: marathon, error: mErr } = await supabase.from('marathons').select('participation_fee').eq('id', marathon_id).single();
      if (mErr) throw new Error(mErr.message);
      const limit = Number(marathon?.participation_fee || 0);

      const { data: existing, error: exErr } = await supabase.from('payments').select('amount').eq('lead_id', lead_id);
      if (exErr) throw new Error(exErr.message);
      const currentTotal = (existing || []).reduce((s, e) => s + Number(e.amount), 0);

      if (limit > 0) {
        const remaining = limit - currentTotal;
        if (remaining <= 0) throw new Error('Le montant total de la participation a déjà atteint la limite');
      }
      const amt = limit > 0 ? Math.min(requested, limit - currentTotal) : requested;

      const { data, error } = await supabase.from('payments').insert({
        id: uuidv4(), lead_id, marathon_id, amount: amt, created_by, created_by_name
      }).select().single();
      if (error) throw new Error(errMsg(error));

      const { data: payLead } = await supabase.from('leads').select('full_name').eq('id', lead_id).single();
      await supabase.from('cash_ledger').insert({
        id: uuidv4(), type: 'revenue', category: 'participation',
        description: `Participation - ${payLead?.full_name || ''}`, amount: amt,
        lead_id, marathon_id, created_by, created_by_name
      });
      return res({ payment: data });
    }
  },

  put: async (url, payload = {}) => {
    if (url.match(/^\/users\/([^/]+)\/code$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('users').update({ code: payload.code }).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ user: data });
    }
    if (url.match(/^\/users\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('users').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ user: data });
    }
    if (url.match(/^\/marathons\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('marathons').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ marathon: data });
    }
    if (url.match(/^\/expenses\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('expenses').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ expense: data });
    }
    if (url.match(/^\/cursos\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('cursos').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ curso: data });
    }
    if (url.match(/^\/tasks\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ task: data });
    }
    if (url.match(/^\/documents\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('documents').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ document: data });
    }
    if (url.match(/^\/leads\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data: before } = await supabase.from('leads').select('status').eq('id', id).single();
      const { data, error } = await supabase.from('leads').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));

      // Inscription revenue has no payment record of its own — it's charged
      // automatically the moment a lead first becomes Inscrit/Participant.
      // This is the one place that transition is detectable, so it's the
      // hook point for logging it — guarded so re-saving an already-enrolled
      // lead (or toggling Inscrit <-> Participant via attendance) never
      // double-counts it.
      if (before && !isEnrolled(before) && isEnrolled(data)) {
        const { data: already } = await supabase.from('cash_ledger').select('id').eq('lead_id', id).eq('category', 'inscription').maybeSingle();
        if (!already) {
          await supabase.from('cash_ledger').insert({
            id: uuidv4(), type: 'revenue', category: 'inscription',
            description: `Inscription - ${data.full_name}`, amount: 1000, lead_id: id, marathon_id: data.marathon_id
          });
        }
      }
      return res({ lead: data });
    }
    if (url.match(/^\/notifications\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('notifications').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ notification: data });
    }
    if (url.match(/^\/methodologies\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const { data, error } = await supabase.from('sales_methodologies').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ methodology: data });
    }
    if (url.match(/^\/pedagogie\/program-topics\/([^/]+)$/)) {
      const id = url.split('/')[3];
      const { data, error } = await supabase.from('program_topics').update(payload).eq('id', id).select().single();
      if (error) throw new Error(errMsg(error));
      return res({ topic: data });
    }
  },
  
  delete: async (url) => {
    if (url.match(/^\/users\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('users').delete().eq('id', id);
      return res({ message: 'Utilisateur supprimé' });
    }
    if (url.match(/^\/expenses\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('expenses').delete().eq('id', id);
      return res({ message: 'Dépense supprimée' });
    }
    if (url.match(/^\/cursos\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('cursos').delete().eq('id', id);
      return res({ message: 'Curso supprimé' });
    }
    if (url.match(/^\/tasks\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('tasks').delete().eq('id', id);
      return res({ message: 'Tâche supprimée' });
    }
    if (url.match(/^\/documents\/([^/]+)$/)) {
      const id = url.split('/')[2];
      // The storage object itself has no foreign key tying it to this row,
      // so it has to be removed explicitly — a cascade on `documents` would
      // only clean up the metadata and leave the file orphaned in the bucket.
      const { data: doc } = await supabase.from('documents').select('storage_path').eq('id', id).single();
      if (doc?.storage_path) await supabase.storage.from('documents').remove([doc.storage_path]);
      await supabase.from('documents').delete().eq('id', id);
      return res({ message: 'Document supprimé' });
    }
    if (url.match(/^\/document-shares\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('document_shares').delete().eq('id', id);
      return res({ message: 'Partage retiré' });
    }
    if (url.match(/^\/task-attachments\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('task_attachments').delete().eq('id', id);
      return res({ message: 'Pièce jointe retirée' });
    }
    if (url.match(/^\/expenses\/entries\/([^/]+)$/)) {
      const id = url.split('/')[3];
      await supabase.from('expense_entries').delete().eq('id', id);
      await supabase.from('cash_ledger').delete().eq('expense_entry_id', id);
      return res({ message: 'Entrée supprimée' });
    }
    if (url.match(/^\/commissions\/payments\/([^/]+)$/)) {
      const id = url.split('/')[3];
      await supabase.from('commission_payments').delete().eq('id', id);
      return res({ message: 'Paiement de commission annulé' });
    }
    if (url.match(/^\/marathons\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('marathons').update({ active: false }).eq('id', id);
      return res({ message: 'Marathon désactivée' });
    }
    if (url.match(/^\/leads\/([^/]+)$/)) {
      const id = url.split('/')[2];
      const uId = localStorage.getItem('panacee_user_id');
      const { data: me } = await supabase.from('users').select('*').eq('id', uId).single();

      if (me.role === 'admin_principal') {
        await supabase.from('leads').delete().eq('id', id);
        return res({ message: 'Lead supprimé' });
      } else {
        await supabase.from('deletion_requests').insert({
          id: uuidv4(), lead_id: id, vendeur_id: me.id, vendeur_name: me.name, status: 'pending'
        });
        return res({ message: 'Demande de suppression envoyée' });
      }
    }
    if (url.match(/^\/methodologies\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('sales_methodologies').delete().eq('id', id);
      return res({ message: 'Méthodologie supprimée' });
    }
    if (url.match(/^\/payments\/([^/]+)$/)) {
      const id = url.split('/')[2];
      await supabase.from('payments').delete().eq('id', id);
      return res({ message: 'Paiement supprimé' });
    }
    if (url.match(/^\/pedagogie\/extra-dates\/([^/]+)$/)) {
      const id = url.split('/')[3];
      await supabase.from('class_extra_dates').delete().eq('id', id);
      return res({ message: 'Date supprimée' });
    }
  }
};

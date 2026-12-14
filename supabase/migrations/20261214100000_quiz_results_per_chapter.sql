-- NPS Live Quiz: each chapter has its own results.
--
-- While a chapter is running (its intro, questions, reveals and results), the big
-- screen's leaderboard and each phone's standing count only that chapter's points,
-- so every chapter starts from zero. When the session ends, both show the total of
-- all chapters again. The presenter console, the CSV export and the question
-- analysis are unchanged: they already carry each chapter's points and the total.
--
-- Responses gain 'leaderboardScope' (screen) and 'standingScope' (phone):
-- 'chapter' or 'session'. Clients built before this change keep working; they
-- only label a chapter's points as the total.
--
-- Nothing here changes a table, so it can be applied while a session is open; it
-- is still best applied between questions.

-- Standings for a session, or for one chapter of it (p_chapter_id). The same rules
-- as app_private.leaderboard: only revealed questions count, same tie-breaks.
create or replace function app_private.standings(p_session_id uuid, p_chapter_id text)
returns table (
  participant_id     uuid,
  display_name       text,
  joined_at          timestamptz,
  last_seen_at       timestamptz,
  total_points       int,
  correct_count      int,
  incorrect_count    int,
  timed_out_count    int,
  answered_count     int,
  accuracy           numeric,
  avg_response_ms    int,
  chapters_completed int,
  chapter_points     jsonb,
  rank               int)
language sql stable set search_path = '' as $$
  with s as (
    select coalesce(se.settings->>'feedbackMode', 'on_reveal') as fm
    from public.sessions se where se.id = p_session_id
  ),
  qn as (
    select q.chapter_id, count(*)::int as n
    from public.session_questions q where q.session_id = p_session_id
    group by q.chapter_id
  ),
  a as (
    select a.participant_id, a.chapter_id, a.status, a.is_correct, a.points_awarded, a.response_time_ms
    from public.answers a
    join public.session_questions q on q.session_id = a.session_id and q.question_id = a.question_id
    cross join s
    where a.session_id = p_session_id
      and a.voided_at is null
      and (q.revealed_at is not null or s.fm = 'immediate')
      and (p_chapter_id is null or a.chapter_id = p_chapter_id)
  ),
  per_p as (
    select p.id as participant_id, p.display_name, p.joined_at, p.last_seen_at,
           coalesce(sum(a.points_awarded), 0)::int                          as total_points,
           (count(*) filter (where a.is_correct))::int                       as correct_count,
           (count(*) filter (where a.status = 'answered' and not a.is_correct))::int as incorrect_count,
           (count(*) filter (where a.status = 'timed_out'))::int             as timed_out_count,
           (count(*) filter (where a.status = 'answered'))::int              as answered_count,
           avg(a.response_time_ms) filter (where a.status = 'answered')      as avg_rt
    from public.participants p
    left join a on a.participant_id = p.id
    where p.session_id = p_session_id and p.removed_at is null
    group by p.id, p.display_name, p.joined_at, p.last_seen_at
  ),
  per_c as (
    select a.participant_id, a.chapter_id, sum(a.points_awarded)::int as pts, count(*)::int as cnt
    from a group by a.participant_id, a.chapter_id
  ),
  per_c_agg as (
    select c.participant_id,
           jsonb_object_agg(c.chapter_id, c.pts) as chapter_points,
           (count(*) filter (where c.cnt >= qn.n))::int as chapters_completed
    from per_c c join qn on qn.chapter_id = c.chapter_id
    group by c.participant_id
  )
  select pp.participant_id, pp.display_name, pp.joined_at, pp.last_seen_at,
         pp.total_points, pp.correct_count, pp.incorrect_count, pp.timed_out_count, pp.answered_count,
         case when (pp.correct_count + pp.incorrect_count + pp.timed_out_count) > 0
              then round(100.0 * pp.correct_count / (pp.correct_count + pp.incorrect_count + pp.timed_out_count), 1)
              else 0 end,
         round(pp.avg_rt)::int,
         coalesce(ca.chapters_completed, 0),
         coalesce(ca.chapter_points, '{}'::jsonb),
         (row_number() over (order by pp.total_points desc, pp.correct_count desc,
                                      pp.avg_rt asc nulls last, pp.joined_at asc, pp.participant_id asc))::int
  from per_p pp
  left join per_c_agg ca on ca.participant_id = pp.participant_id
$$;

-- Which chapter the standings follow: the active chapter until the session ends.
create or replace function app_private.standings_chapter(p_s public.sessions)
returns text language sql immutable set search_path = '' as $$
  select case when p_s.status <> 'ended' and p_s.phase <> 'ended' then p_s.active_chapter_id end
$$;

create or replace function public.get_participant_state(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_p        public.participants;
  v_s        public.sessions;
  v_q        public.session_questions;
  v_a        public.answers;
  v_fm       text;
  v_show     boolean;
  v_total    int;
  v_count    int;
  v_stats    jsonb;
  v_chapters jsonb;
  v_question jsonb := null;
  v_standing jsonb := null;
begin
  v_p := app_private.participant_by_token(p_token);
  if v_p.last_seen_at < now() - interval '10 seconds' then
    update public.participants set last_seen_at = now() where id = v_p.id;
  end if;

  select * into v_s from public.sessions s where s.id = v_p.session_id;
  v_fm := coalesce(v_s.settings->>'feedbackMode', 'on_reveal');

  v_stats := app_private.participant_chapter_stats(v_s.id, v_p.id);
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.chapter_id, 'title', c.title, 'description', c.description,
           'order', c.sort_order, 'status', c.status,
           'questionCount', (select count(*) from public.session_questions q
                             where q.session_id = c.session_id and q.chapter_id = c.chapter_id),
           'stats', coalesce(v_stats->c.chapter_id, '{}'::jsonb)) order by c.sort_order), '[]'::jsonb)
    into v_chapters
  from public.session_chapters c where c.session_id = v_s.id;

  if v_s.phase in ('question', 'reveal') and v_s.active_question_id is not null then
    select * into v_q from public.session_questions q
    where q.session_id = v_s.id and q.question_id = v_s.active_question_id;
    select count(*) into v_total from public.session_questions q
    where q.session_id = v_s.id and q.chapter_id = v_q.chapter_id;
    select * into v_a from public.answers a
    where a.participant_id = v_p.id and a.question_id = v_q.question_id and a.voided_at is null;
    v_show := v_s.phase = 'reveal' or v_fm = 'immediate';

    v_question := jsonb_build_object(
      'id', v_q.question_id, 'chapterId', v_q.chapter_id,
      'index', v_q.sort_order, 'total', v_total,
      'type', v_q.question_type,
      'text', v_q.question_text, 'options', v_q.options,
      'durationSeconds', v_q.duration_seconds,
      'startedAt', v_s.question_started_at, 'deadline', v_s.question_deadline,
      'paused', v_s.paused, 'pausedRemainingMs', v_s.paused_remaining_ms,
      'revealed', v_s.phase = 'reveal',
      'correctOptionIds', case when v_s.phase = 'reveal' then to_jsonb(v_q.correct_option_ids) end,
      'correctOptionId', case when v_s.phase = 'reveal' then v_q.correct_option_ids[1] end,
      'explanation', case when v_s.phase = 'reveal' then v_q.explanation end,
      'myAnswer', case when v_a.id is null then null else jsonb_build_object(
          'selectedOptionIds', to_jsonb(v_a.selected_option_ids),
          'selectedOptionId', v_a.selected_option_id,
          'status', v_a.status,
          'responseTimeMs', v_a.response_time_ms,
          'isCorrect', case when v_show then v_a.is_correct end,
          'points', case when v_show then v_a.points_awarded end) end);
  end if;

  if v_s.phase <> 'question' or v_fm = 'immediate' then
    select jsonb_build_object(
             'rank', l.rank, 'totalPoints', l.total_points,
             'correctCount', l.correct_count, 'incorrectCount', l.incorrect_count,
             'timedOutCount', l.timed_out_count, 'answeredCount', l.answered_count,
             'accuracy', l.accuracy, 'avgResponseMs', l.avg_response_ms,
             'chaptersCompleted', l.chapters_completed, 'chapterPoints', l.chapter_points)
      into v_standing
    from app_private.standings(v_s.id, app_private.standings_chapter(v_s)) l
    where l.participant_id = v_p.id;
  end if;

  select count(*) into v_count from public.participants p
  where p.session_id = v_s.id and p.removed_at is null;

  return jsonb_build_object(
    'serverTime', now(),
    'session', jsonb_build_object(
        'id', v_s.id, 'code', v_s.code, 'title', v_s.title, 'status', v_s.status,
        'phase', v_s.phase, 'registrationOpen', v_s.registration_open,
        'activeChapterId', v_s.active_chapter_id, 'paused', v_s.paused,
        'version', v_s.version, 'feedbackMode', v_fm,
        'scoringMode', coalesce(v_s.settings->>'scoringMode', 'linear')),
    'participant', jsonb_build_object('id', v_p.id, 'displayName', v_p.display_name, 'joinedAt', v_p.joined_at),
    'participantCount', v_count,
    'chapters', v_chapters,
    'question', v_question,
    'standing', v_standing,
    'standingScope', case when app_private.standings_chapter(v_s) is null then 'session' else 'chapter' end);
end $$;

create or replace function public.get_screen_state(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_s        public.sessions;
  v_q        public.session_questions;
  v_n        int;
  v_size     int;
  v_total    int;
  v_answered int;
  v_chapter  jsonb;
  v_question jsonb := null;
  v_reveal   jsonb := null;
  v_lb       jsonb := null;
begin
  select * into v_s from public.sessions s where s.code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select count(*) into v_n from public.participants p where p.session_id = v_s.id and p.removed_at is null;
  v_size := coalesce((v_s.settings->>'screenLeaderboardSize')::int, 10);

  select jsonb_build_object('id', c.chapter_id, 'title', c.title, 'description', c.description,
                            'order', c.sort_order, 'status', c.status,
                            'questionCount', (select count(*) from public.session_questions q
                                              where q.session_id = c.session_id and q.chapter_id = c.chapter_id))
    into v_chapter
  from public.session_chapters c
  where c.session_id = v_s.id and c.chapter_id = v_s.active_chapter_id;

  if v_s.phase in ('question', 'reveal') and v_s.active_question_id is not null then
    select * into v_q from public.session_questions q
    where q.session_id = v_s.id and q.question_id = v_s.active_question_id;
    select count(*) into v_total from public.session_questions q
    where q.session_id = v_s.id and q.chapter_id = v_q.chapter_id;
    select count(*) into v_answered from public.answers a
    where a.session_id = v_s.id and a.question_id = v_q.question_id
      and a.voided_at is null and a.status = 'answered';

    v_question := jsonb_build_object(
      'id', v_q.question_id, 'index', v_q.sort_order, 'total', v_total,
      'type', v_q.question_type,
      'text', v_q.question_text, 'options', v_q.options,
      'durationSeconds', v_q.duration_seconds,
      'startedAt', v_s.question_started_at, 'deadline', v_s.question_deadline,
      'paused', v_s.paused, 'pausedRemainingMs', v_s.paused_remaining_ms,
      'answeredCount', v_answered);

    if v_s.phase = 'reveal' then
      select jsonb_build_object(
               'correctOptionIds', to_jsonb(v_q.correct_option_ids),
               'correctOptionId', v_q.correct_option_ids[1],
               'explanation', v_q.explanation,
               'distribution', app_private.option_counts(v_s.id, v_q.question_id, false),
               'answeredCount', v_answered,
               'correctCount', (select count(*) from public.answers a
                                where a.session_id = v_s.id and a.question_id = v_q.question_id
                                  and a.voided_at is null and a.is_correct),
               'timedOutCount', (select count(*) from public.answers a
                                 where a.session_id = v_s.id and a.question_id = v_q.question_id
                                   and a.voided_at is null and a.status = 'timed_out'))
        into v_reveal;
    end if;
  end if;

  if v_s.phase <> 'question' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'rank', l.rank, 'displayName', l.display_name, 'totalPoints', l.total_points,
             'correctCount', l.correct_count, 'accuracy', l.accuracy,
             'chaptersCompleted', l.chapters_completed) order by l.rank), '[]'::jsonb)
      into v_lb
    from app_private.standings(v_s.id, app_private.standings_chapter(v_s)) l
    where l.rank <= v_size;
  end if;

  return jsonb_build_object(
    'serverTime', now(),
    'session', jsonb_build_object('id', v_s.id, 'code', v_s.code, 'title', v_s.title,
                                  'status', v_s.status, 'phase', v_s.phase,
                                  'registrationOpen', v_s.registration_open,
                                  'paused', v_s.paused, 'version', v_s.version),
    'participantCount', v_n,
    'chapter', v_chapter,
    'chapters', (select coalesce(jsonb_agg(jsonb_build_object('id', c.chapter_id, 'title', c.title,
                                                              'order', c.sort_order, 'status', c.status)
                                           order by c.sort_order), '[]'::jsonb)
                 from public.session_chapters c where c.session_id = v_s.id),
    'question', v_question,
    'reveal', v_reveal,
    'leaderboard', v_lb,
    'leaderboardScope', case when app_private.standings_chapter(v_s) is null then 'session' else 'chapter' end);
end $$;

revoke execute on all functions in schema app_private from public;

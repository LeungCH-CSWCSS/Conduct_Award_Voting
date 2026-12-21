-- 1. 管理員白名單表
create table if not exists public.admin_users (
  email text primary key,
  created_at timestamptz not null default now()
);

-- 2. 學生資料表
create table if not exists public.students (
  student_code text primary key,
  class_code text not null,
  seat_no int not null,
  name_zh text not null default '',
  name_en text not null default '',
  eligible boolean not null default true,
  vote_count int not null default 0,
  updated_at timestamptz not null default now()
);

-- 3. 教師任教班別與權重表
create table if not exists public.teacher_classes (
  id bigserial primary key,
  teacher_code text not null,
  teacher_email text,
  class_code text not null,
  is_ct boolean not null default false,
  max_lesson numeric not null default 0,
  weight int not null default 1 check (weight in (1, 2)),
  subjects text not null default '',
  unique (teacher_code, class_code)
);

-- 4. 投票紀錄表（每位教師對每個班別限投一次）
create table if not exists public.votes (
  id bigserial primary key,
  voter_email text not null,
  class_code text not null,
  student_code text not null references public.students(student_code) on delete cascade,
  weight int not null default 1 check (weight in (1, 2)),
  created_at timestamptz not null default now(),
  unique (voter_email, class_code)
);

-- 5. 自動更新 students.vote_count 的 Trigger
create or replace function public.sync_student_vote_count()
returns trigger
language plpgsql
security definer
as $$
begin
  if tg_op = 'INSERT' then
    update public.students
    set vote_count = vote_count + new.weight
    where student_code = new.student_code;
    return new;
  elsif tg_op = 'DELETE' then
    update public.students
    set vote_count = greatest(0, vote_count - old.weight)
    where student_code = old.student_code;
    return old;
  elsif tg_op = 'UPDATE' then
    update public.students
    set vote_count = greatest(0, vote_count - old.weight)
    where student_code = old.student_code;
    update public.students
    set vote_count = vote_count + new.weight
    where student_code = new.student_code;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_votes_sync_count on public.votes;
create trigger trg_votes_sync_count
after insert or update or delete on public.votes
for each row execute function public.sync_student_vote_count();

-- 6. 啟用 RLS 安全規則
alter table public.admin_users enable row level security;
alter table public.students enable row level security;
alter table public.teacher_classes enable row level security;
alter table public.votes enable row level security;

-- 已登入教師可讀取學生與教師班別
drop policy if exists "authenticated can read students" on public.students;
create policy "authenticated can read students"
on public.students for select
to authenticated
using (true);

drop policy if exists "authenticated can read teacher_classes" on public.teacher_classes;
create policy "authenticated can read teacher_classes"
on public.teacher_classes for select
to authenticated
using (true);

-- 教師只能新增與讀取自己的選票
drop policy if exists "users can read own votes" on public.votes;
create policy "users can read own votes"
on public.votes for select
to authenticated
using (voter_email = (auth.jwt() ->> 'email'));

drop policy if exists "users can insert own votes" on public.votes;
create policy "users can insert own votes"
on public.votes for insert
to authenticated
with check (voter_email = (auth.jwt() ->> 'email'));

-- 管理員可讀取所有選票與管理員表
drop policy if exists "admins can read all votes" on public.votes;
create policy "admins can read all votes"
on public.votes for select
to authenticated
using (
  exists (
    select 1 from public.admin_users a
    where lower(a.email) = lower(auth.jwt() ->> 'email')
  )
);

drop policy if exists "admins can read admin_users" on public.admin_users;
create policy "admins can read admin_users"
on public.admin_users for select
to authenticated
using (lower(email) = lower(auth.jwt() ->> 'email'));

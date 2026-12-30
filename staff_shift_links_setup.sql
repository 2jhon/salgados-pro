-- ====================================================================================
-- SCRIPT DE LINKS DE TURNO PARA FUNCIONÁRIOS (WHATSAPP -> BARRACA/FÁBRICA)
-- ====================================================================================
-- Execute este script no SQL Editor do seu painel do Supabase.
-- Observação: O backend também possui fallback automático caso as tabelas ainda
-- não tenham sido criadas manualmente.

CREATE TABLE IF NOT EXISTS public.manager_shift_links (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    manager_id TEXT NOT NULL,
    manager_name TEXT,
    section_id TEXT NOT NULL,
    section_name TEXT,
    token TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_manager_shift_links_token ON public.manager_shift_links(token);
CREATE INDEX IF NOT EXISTS idx_manager_shift_links_ws_sec ON public.manager_shift_links(workspace_id, section_id);

CREATE TABLE IF NOT EXISTS public.staff_shift_reports (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    link_id TEXT NOT NULL,
    manager_id TEXT NOT NULL,
    section_id TEXT NOT NULL,
    section_name TEXT,
    staff_name TEXT NOT NULL,
    needs_notes TEXT,
    waste_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    leftover_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPLIED', 'DISMISSED')),
    applied_by TEXT,
    applied_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_shift_reports_ws_sec ON public.staff_shift_reports(workspace_id, section_id, status);
CREATE INDEX IF NOT EXISTS idx_staff_shift_reports_created ON public.staff_shift_reports(created_at DESC);

ALTER TABLE public.manager_shift_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_shift_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Isolar manager_shift_links por workspace" ON public.manager_shift_links;
CREATE POLICY "Isolar manager_shift_links por workspace"
    ON public.manager_shift_links
    FOR ALL
    TO authenticated
    USING (workspace_id = get_my_workspace_id() OR is_super_admin())
    WITH CHECK (workspace_id = get_my_workspace_id() OR is_super_admin());

DROP POLICY IF EXISTS "Isolar staff_shift_reports por workspace" ON public.staff_shift_reports;
CREATE POLICY "Isolar staff_shift_reports por workspace"
    ON public.staff_shift_reports
    FOR ALL
    TO authenticated
    USING (workspace_id = get_my_workspace_id() OR is_super_admin())
    WITH CHECK (workspace_id = get_my_workspace_id() OR is_super_admin());

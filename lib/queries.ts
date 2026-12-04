import { supabase } from '@/lib/supabase/client';
import { Employee, Department, Shift, Branch, Profile } from '@/lib/types';

export async function fetchDepartments(orgId: string): Promise<Department[]> {
  const { data, error } = await supabase
    .from('departments')
    .select('*')
    .eq('organization_id', orgId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data as Department[];
}

export async function fetchBranches(orgId: string): Promise<Branch[]> {
  const { data, error } = await supabase
    .from('branches')
    .select('*')
    .eq('organization_id', orgId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data as Branch[];
}

export async function fetchShifts(orgId: string): Promise<Shift[]> {
  const { data, error } = await supabase
    .from('shifts')
    .select('*')
    .eq('organization_id', orgId)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data as Shift[];
}

export async function fetchProfiles(orgId: string): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('organization_id', orgId)
    .order('full_name');
  if (error) throw error;
  return data as Profile[];
}

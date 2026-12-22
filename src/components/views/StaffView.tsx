import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { ALL_PERMISSIONS } from '../../data/demoStore';
import type { PermissionKey } from '../../types/domain';
import { PageHeading } from '../ui/SectionPrimitives';

export const StaffView: React.FC = () => {
  const { scopedUsers, addStaffMember, updateStaffPermissions, toggleStaffStatus, hasPermission } =
    useAppState();

  const canManage = hasPermission('staff:manage');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    role: 'operator' as 'operator' | 'tenant_admin',
    permissions: ['cards:create', 'cards:sell', 'subscribers:view', 'reports:view'] as PermissionKey[],
  });

  const toggleNewPerm = (key: PermissionKey) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((k) => k !== key)
        : [...prev.permissions, key],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.email.trim()) return;
    addStaffMember(form);
    setForm({
      fullName: '',
      email: '',
      role: 'operator',
      permissions: ['cards:create', 'cards:sell', 'subscribers:view', 'reports:view'],
    });
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="الموظفون والصلاحيات"
        subtitle="إدارة حسابات الموظفين وتخصيص صلاحيات كل موظف بدقة دون منحه الوصول إلى الإعدادات الحساسة افتراضياً."
        action={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              <Plus size={15} />
              إضافة موظف
            </button>
          ) : null
        }
      />

      {showForm && canManage ? (
        <form onSubmit={handleSubmit} className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">حساب موظف جديد</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">الاسم الكامل</span>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="موظف نقطة بيع"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">البريد الإلكتروني</span>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="staff@demo.example"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">الدور</span>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as 'operator' | 'tenant_admin' })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                <option value="operator">موظف تشغيل (Operator)</option>
                <option value="tenant_admin">مدير مساعد (Tenant Admin)</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-2">
            {ALL_PERMISSIONS.map((perm) => (
              <label key={perm.key} className="flex items-start gap-2 text-xs text-[#D4D4D8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.permissions.includes(perm.key)}
                  onChange={() => toggleNewPerm(perm.key)}
                  className="accent-[#D4AF37] mt-0.5"
                />
                <span>
                  <span className="block font-medium">{perm.labelAr}</span>
                  <span className="text-[11px] text-[#71717A]">{perm.descriptionAr}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              حفظ الموظف
            </button>
          </div>
        </form>
      ) : null}

      <div className="space-y-4">
        {scopedUsers.map((user) => (
          <div key={user.id} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#F4F4F5]">{user.fullName}</h3>
                <div className="text-xs text-[#71717A] flex items-center gap-2">
                  <span>{user.email}</span>
                  <span aria-hidden="true">·</span>
                  <span>{user.role === 'tenant_admin' ? 'مدير العميل' : 'موظف تشغيل'}</span>
                  <span aria-hidden="true">·</span>
                  <span className={user.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                    {user.status === 'active' ? 'نشط' : 'موقوف'}
                  </span>
                </div>
              </div>
              {canManage && user.role !== 'tenant_admin' ? (
                <button
                  type="button"
                  onClick={() => toggleStaffStatus(user.id)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[#272730] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer w-fit"
                >
                  {user.status === 'active' ? 'إيقاف الحساب' : 'تفعيل الحساب'}
                </button>
              ) : null}
            </div>

            {user.role === 'operator' ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 border-t border-[#272730] pt-4">
                {ALL_PERMISSIONS.map((perm) => {
                  const enabled = user.permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-center gap-2 text-xs ${canManage ? 'cursor-pointer' : 'opacity-70'}`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={enabled}
                        onChange={() => {
                          const next = enabled
                            ? user.permissions.filter((p) => p !== perm.key)
                            : [...user.permissions, perm.key];
                          updateStaffPermissions(user.id, next);
                        }}
                        className="accent-[#D4AF37]"
                      />
                      <span className={enabled ? 'text-[#E5C558]' : 'text-[#71717A]'}>{perm.labelAr}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-[#A1A1AA] border-t border-[#272730] pt-3">
                يملك كامل الصلاحيات الإدارية داخل مساحة عمل هذا العميل فقط.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

import React from 'react';

interface State {
  hasError: boolean;
  errorText: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorText: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorText: error.message || 'حدث خطأ غير متوقع.' };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0A0A0C] text-[#F4F4F5] flex items-center justify-center p-6"
        >
          <div className="max-w-lg w-full rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#E5C558]">تنبيه في تشغيل التطبيق</h1>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              واجهت الواجهة خطأ أثناء تنفيذ عملية أو قراءة بيانات. قد يكون ذلك بسبب صلاحيات قاعدة البيانات أو انقطاع الاتصال.
            </p>
            <pre className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-3 text-xs text-rose-300 overflow-x-auto max-h-40 whitespace-pre-wrap">
              {this.state.errorText}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorText: '' })}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

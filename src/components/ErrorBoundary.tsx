import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '알 수 없는 오류가 발생했습니다.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full max-w-full overflow-x-hidden flex items-center justify-center bg-[#FFF9EB] px-4 text-[#553F30]">
          <div className="max-w-md w-full rounded-[24px] border border-[#765B48]/20 bg-white p-8 text-center shadow-sm">
            <h1 className="font-display text-2xl text-[#553F30]">
              잠시 연결이 고르지 못했어요
            </h1>
            <p className="mt-2 text-sm text-[#765B48] break-keep">
              페이지를 새로고침하면 다시 정상적으로 이용하실 수 있습니다.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-[16px] bg-[#765B48] px-6 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] cursor-pointer"
            >
              새로고침하기
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

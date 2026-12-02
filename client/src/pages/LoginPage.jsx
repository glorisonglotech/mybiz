import React from "react";
import { LoginForm } from "@/components/Login";

function LoginPage() {
  return (
    <main className="min-h-screen bg-white px-5 py-14 sm:py-20">
      <div className="mx-auto w-full max-w-md">
        <LoginForm />
      </div>
    </main>
  );
}

export default LoginPage;

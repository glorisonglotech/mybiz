import React from "react";
import { Signup } from "@/components/Signup";

function SignupPage() {
  return (
    <main className="min-h-screen bg-white px-5 py-14 sm:py-20">
      <div className="mx-auto w-full max-w-lg">
        <Signup />
      </div>
    </main>
  );
}

export default SignupPage;

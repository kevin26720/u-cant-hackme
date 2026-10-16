'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { GoogleIcon } from '@/components/icons/google-icon';
import { Github, KeyRound } from 'lucide-react';

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
  }

  return (
    <div className="w-full flex flex-col items-center font-terminal">
      <h1 className="mb-14 text-[40px] font-bold text-black text-center">
        Iniciar Sesión
      </h1>

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-10">
        
        {/* Email Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-[32px] text-black">
            Email
          </label>
          <input
            type="email"
            id="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full h-[70px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-2xl text-black outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        {/* Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-[32px] text-black">
            Contraseña
          </label>
          <input
            type="password"
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="w-full h-[70px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-2xl text-black outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        <div className="text-center w-full">
          <Link href="#" className="text-[24px] text-black/50 hover:text-black transition-colors">
            ¿Olvidaste tu contraseña?
          </Link>
        </div>

        {/* Ingresar Button */}
        <button
          type="submit"
          className="w-full h-[61px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 mt-4"
        >
          Ingresar
        </button>
      </form>

      {/* Separator */}
      <div className="my-10 flex w-full items-center gap-4">
        <div className="h-[1px] flex-1 bg-black" />
        <span className="text-[24px] text-black/50 font-normal">ó</span>
        <div className="h-[1px] flex-1 bg-black" />
      </div>

      {/* Federated Auth */}
      <div className="flex w-full flex-col gap-6">
        <button
          type="button"
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <GoogleIcon className="h-10 w-10" />
          Google
        </button>
        <button
          type="button"
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <Github className="h-10 w-10" />
          GitHub
        </button>
        <button
          type="button"
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <KeyRound className="h-10 w-10" />
          Inicio de sesión único
        </button>
      </div>

      <div className="mt-14 text-center">
        <span className="text-[24px] text-black/50">¿Eres nuevo en U Can´t Hack Me? </span>
        <Link href="/register" className="text-[24px] font-bold text-[#0C1222] hover:underline">
          Registrarse
        </Link>
      </div>

      <div className="mt-10 flex items-center justify-center gap-4 text-[24px] text-black/50">
        <Link href="#" className="hover:text-black">Términos</Link>
        <span>.</span>
        <Link href="#" className="hover:text-black">Privacidad</Link>
        <span>.</span>
        <Link href="#" className="hover:text-black">Ayuda</Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

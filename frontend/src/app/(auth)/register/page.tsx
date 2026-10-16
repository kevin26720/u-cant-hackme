'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';

function RegisterForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
  }

  return (
    <div className="w-full flex flex-col items-center font-terminal">
      <h1 className="mb-4 text-[40px] font-bold text-black text-center">
        Crear cuenta
      </h1>
      
      <p className="mb-14 text-[24px] text-black/50 text-center max-w-[563px]">
        Adentrate en el mundo de la ciberseguridad y desarrolla habilidades
      </p>

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-8">
        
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
            placeholder="tucorreo@email.com"
            required
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        {/* Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-[32px] text-black">
            Contraseña
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caractéres"
              required
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/50 hover:text-black outline-none"
            >
              {showPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
        </div>

        {/* Confirm Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="confirmPassword" className="text-[32px] text-black">
            Confirmar contraseña
          </label>
          <div className="relative">
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              id="confirmPassword"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite la contraseña"
              required
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/50 hover:text-black outline-none"
            >
              {showConfirmPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className="w-full h-[63px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 mt-8"
        >
          Ingresar
        </button>
      </form>

      {/* Login Link */}
      <div className="mt-14 flex items-center gap-2">
        <span className="text-[24px] text-black/50">¿Ya tienes cuenta?</span>
        <Link href="/login" className="text-[24px] font-bold text-[#0C1222] hover:underline">
          Iniciar Sesión
        </Link>
      </div>

      {/* Separator Lines (Optional, based on design. The design showed lines next to the text but typically they are just simple separators) */}
      <div className="my-10 flex w-full items-center gap-4 hidden">
        <div className="h-[1px] flex-1 bg-black" />
        <div className="h-[1px] flex-1 bg-black" />
      </div>

      {/* Footer Links */}
      <div className="mt-10 flex items-center justify-center gap-4 text-[24px] text-black/50">
        <Link href="#" className="hover:text-black transition-colors">Términos</Link>
        <span>.</span>
        <Link href="#" className="hover:text-black transition-colors">Privacidad</Link>
        <span>.</span>
        <Link href="#" className="hover:text-black transition-colors">Ayuda</Link>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}

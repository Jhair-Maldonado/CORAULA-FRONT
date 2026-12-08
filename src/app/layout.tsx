import React from 'react';
import { AuthProvider } from '@/contexts/AuthContext';
import { PasswordChangeGate } from '@/components/PasswordChangeGate';
import { UsagePolicyGate } from '@/components/UsagePolicyGate';
import { ModoEntornoBanner } from '@/components/ui/ModoEntornoBanner';
import './globals.css';

export const metadata = {
  title: 'CORAULA | Gestión Académica',
  description: 'Sistema de Control y Registro Académico de Aula',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className="bg-canvas text-ink antialiased min-h-screen flex flex-col font-sans">
        <AuthProvider>
          <PasswordChangeGate>
            <UsagePolicyGate>
              {children}
            </UsagePolicyGate>
          </PasswordChangeGate>
        </AuthProvider>
        <ModoEntornoBanner />
      </body>
    </html>
  );
}

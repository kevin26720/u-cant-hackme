import { render, screen } from '@testing-library/react';
import { VpnModal } from '@/components/skill-tree/vpn-modal';

const base = { open: true, onClose: jest.fn(), onDownload: jest.fn(), downloading: false, error: null };

describe('VpnModal — what happens after the download', () => {
  it('before downloading it shows no progress notice', () => {
    render(<VpnModal {...base} />);
    expect(screen.queryByTestId('vpn-progress')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar Certificado' })).toBeInTheDocument();
  });

  it('after the download it stays open, opens the steps and waits for the tunnel', () => {
    render(<VpnModal {...base} downloaded status="disconnected" />);
    const progress = screen.getByTestId('vpn-progress');
    expect(progress).toHaveAttribute('role', 'status');
    expect(progress).toHaveTextContent('Certificado descargado');
    expect(screen.getByText(/sudo openvpn --config uchm.ovpn/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar de nuevo' })).toBeInTheDocument();
  });

  it('turns into "Conectado" with the tunnel IP as soon as the status flips', () => {
    render(<VpnModal {...base} downloaded status="connected" tunnelIp="10.8.0.5" />);
    expect(screen.getByTestId('vpn-progress')).toHaveTextContent('Conectado');
    expect(screen.getByTestId('vpn-progress')).toHaveTextContent('10.8.0.5');
  });

  it('links the full guide in a new tab so the map keeps its state', () => {
    render(<VpnModal {...base} />);
    const link = screen.getByRole('link', { name: /guía de conexión/i });
    expect(link).toHaveAttribute('href', '/documentation#vpn');
    expect(link).toHaveAttribute('target', '_blank');
  });
});

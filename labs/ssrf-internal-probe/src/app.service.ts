import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  async checkUrl(url: string): Promise<string> {
    try {
      const response = await fetch(url);
      const body = await response.text();
      return `Estado: ${response.status} ${response.statusText}\n\nContenido:\n${body}`;
    } catch (error) {
      return `Error al solicitar la URL: ${error.message}`;
    }
  }
}

'use client';

import { useEffect, useState } from 'react';
import { Trash2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

export default function AdminInstancesPage() {
  const [instances, setInstances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api.admin.instances().then((data) => {
      setInstances(data);
      setLoading(false);
    });
  };

  useEffect(() => {
    load();
  }, []);

  async function handleDestroy(id: string) {
    try {
      await api.admin.destroyInstance(id);
      toast.success('Instance destroyed');
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Destroy failed');
    }
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-heading text-2xl font-semibold">Active Instances</h1>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-5 w-5" />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : instances.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">
          No active instances.
        </p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Lab</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {instances.map((inst) => (
                <TableRow key={inst.id}>
                  <TableCell>{inst.user?.email || inst.user_id}</TableCell>
                  <TableCell>{inst.template?.name || inst.template_id}</TableCell>
                  <TableCell className="font-mono">{inst.vpn_ip}</TableCell>
                  <TableCell>
                    <Badge variant="default">{inst.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">
                    {new Date(inst.expires_at).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleDestroy(inst.id)}
                    >
                      <Trash2 className="mr-1 h-5 w-5" />
                      Destroy
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

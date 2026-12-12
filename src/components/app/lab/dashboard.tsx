'use client'

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Microscope, Beaker, FileText, ClipboardList, Activity, ArrowRight, User, MapPin } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyState, LoadingState, ErrorState } from '@/components/app/common/states'
import { useAppStore } from '@/store/app-store'

export function LabDashboard() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  
  // Dummy data for now, since APIs for lab orders aren't fully wired yet
  const [loading, setLoading] = React.useState(false)
  const [stats, setStats] = React.useState({
    newRequests: 5,
    pendingSamples: 12,
    readyReports: 8,
    todayRevenue: 4500,
  })
  
  const recentOrders = [
    { id: '1', patientName: 'Rahul Kumar', testName: 'Complete Blood Count (CBC)', status: 'SAMPLE_PENDING', time: '10:30 AM', type: 'Home Collection' },
    { id: '2', patientName: 'Sneha Sharma', testName: 'Lipid Profile', status: 'PROCESSING', time: '09:15 AM', type: 'Walk-in' },
    { id: '3', patientName: 'Amit Singh', testName: 'Thyroid Panel', status: 'REPORT_READY', time: 'Yesterday', type: 'Walk-in' },
  ]

  if (!session?.labId && !session?.doctorId) {
    return <EmptyState icon={Microscope} title="No Lab Access" message="You do not have access to a lab." />
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Microscope className="h-6 w-6 text-primary" />
            Lab Dashboard
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">Manage test requests, sample collections, and reports.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setView('lab-tests')}>
            <Beaker className="h-4 w-4 mr-2" />
            Manage Tests
          </Button>
          <Button onClick={() => setView('lab-orders')}>
            <ClipboardList className="h-4 w-4 mr-2" />
            View All Orders
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="p-4 flex flex-col items-center justify-center text-center h-full">
            <Activity className="h-8 w-8 text-primary mb-2 opacity-80" />
            <p className="text-3xl font-bold text-primary">{stats.newRequests}</p>
            <p className="text-sm font-medium text-muted-foreground mt-1">New Requests</p>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4 flex flex-col items-center justify-center text-center h-full">
            <MapPin className="h-8 w-8 text-amber-500 mb-2 opacity-80" />
            <p className="text-3xl font-bold">{stats.pendingSamples}</p>
            <p className="text-sm font-medium text-muted-foreground mt-1">Samples to Collect</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex flex-col items-center justify-center text-center h-full">
            <FileText className="h-8 w-8 text-emerald-500 mb-2 opacity-80" />
            <p className="text-3xl font-bold">{stats.readyReports}</p>
            <p className="text-sm font-medium text-muted-foreground mt-1">Reports Ready</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex flex-col items-center justify-center text-center h-full">
            <div className="text-2xl font-bold mb-2 opacity-80 text-foreground">₹</div>
            <p className="text-3xl font-bold">{stats.todayRevenue}</p>
            <p className="text-sm font-medium text-muted-foreground mt-1">Today's Revenue</p>
          </CardContent>
        </Card>
      </div>

      {/* Recent Orders List */}
      <Card>
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-lg">Recent Test Orders</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {recentOrders.map((order) => (
              <div key={order.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-muted/50 transition-colors">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <h4 className="font-semibold">{order.patientName}</h4>
                    <p className="text-sm text-muted-foreground">{order.testName}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                        {order.type}
                      </span>
                      <span className="text-xs text-muted-foreground">{order.time}</span>
                    </div>
                  </div>
                </div>
                
                <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                  <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                    order.status === 'SAMPLE_PENDING' ? 'bg-amber-100 text-amber-800' :
                    order.status === 'PROCESSING' ? 'bg-blue-100 text-blue-800' :
                    'bg-emerald-100 text-emerald-800'
                  }`}>
                    {order.status.replace('_', ' ')}
                  </span>
                  
                  <Button variant="ghost" size="sm" className="h-8 px-2">
                    {order.status === 'SAMPLE_PENDING' ? 'Collect' : 
                     order.status === 'PROCESSING' ? 'Upload Report' : 'View'}
                    <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

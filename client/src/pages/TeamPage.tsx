/**
 * Team Management Page
 * Manages organization members, roles, and invitations using Clerk
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import {
  useOrganization,
  useAuth,
} from '@clerk/clerk-react'
import type {
  OrganizationMembershipResource,
  OrganizationInvitationResource,
} from '@clerk/types'
import { useOrgContext } from '../hooks/useOrgContext'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Badge } from '../components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import { Skeleton } from '../components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
import {
  Users,
  UserPlus,
  Mail,
  Shield,
  ShieldCheck,
  Crown,
  Trash2,
  RefreshCw,
  MoreHorizontal,
  AlertTriangle,
  FileText,
} from 'lucide-react'
import { Link } from 'react-router-dom'

// Types
type MemberRole = 'org:admin' | 'org:member'

interface Member {
  id: string
  userId: string
  email: string
  firstName: string | null
  lastName: string | null
  imageUrl: string
  role: string
  createdAt: Date
}

interface Invitation {
  id: string
  emailAddress: string
  role: string
  status: string
  createdAt: Date
  // Store the original resource for revoke operations
  _resource?: OrganizationInvitationResource
}

// Helper functions
function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function getRoleBadge(role: string) {
  switch (role) {
    case 'org:admin':
      return (
        <Badge variant="default" className="gap-1">
          <ShieldCheck className="h-3 w-3" />
          Admin
        </Badge>
      )
    case 'org:member':
      return (
        <Badge variant="secondary" className="gap-1">
          <Shield className="h-3 w-3" />
          Member
        </Badge>
      )
    default:
      return (
        <Badge variant="outline" className="gap-1">
          <Crown className="h-3 w-3" />
          Owner
        </Badge>
      )
  }
}

function getInvitationStatusBadge(status: string) {
  switch (status) {
    case 'pending':
      return <Badge variant="secondary">Pending</Badge>
    case 'accepted':
      return <Badge variant="default">Accepted</Badge>
    case 'revoked':
      return <Badge variant="destructive">Revoked</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

// Loading skeletons
function MembersTableSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
    </div>
  )
}

// Main TeamPage component
export function TeamPage() {
  const { organization, isLoaded: isOrgLoaded, membership } = useOrganization({
    memberships: {
      infinite: true,
      keepPreviousData: true,
    },
    invitations: {
      infinite: true,
      keepPreviousData: true,
    },
  })
  const { orgId: backendOrgId, syncOrg } = useOrgContext()
  const { userId } = useAuth()

  // State
  const [members, setMembers] = useState<Member[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [isLoadingMembers, setIsLoadingMembers] = useState(true)
  const [isLoadingInvitations, setIsLoadingInvitations] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Invite dialog state
  const [isInviteDialogOpen, setIsInviteDialogOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<MemberRole>('org:member')
  const [isInviting, setIsInviting] = useState(false)

  // Role change state
  const [memberToChangeRole, setMemberToChangeRole] = useState<Member | null>(null)
  const [newRole, setNewRole] = useState<MemberRole>('org:member')
  const [isChangingRole, setIsChangingRole] = useState(false)

  // Remove member state
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)

  // Revoke invitation state
  const [invitationToRevoke, setInvitationToRevoke] = useState<Invitation | null>(null)
  const [isRevoking, setIsRevoking] = useState(false)

  // Check if current user is admin or owner
  const currentUserRole = membership?.role
  const isAdmin = currentUserRole === 'org:admin' || currentUserRole === 'admin'
  const isOwner = currentUserRole === 'org:owner' || currentUserRole === 'owner'
  const canManageMembers = isAdmin || isOwner

  // Use ref to store organization for stable callbacks
  const organizationRef = useRef(organization)
  organizationRef.current = organization

  // Track the last fetched org ID to prevent duplicate fetches
  const lastFetchedOrgIdRef = useRef<string | null>(null)

  // Fetch members - using ref to avoid dependency on organization object
  const fetchMembers = useCallback(async () => {
    const org = organizationRef.current
    if (!org) return

    setIsLoadingMembers(true)
    setError(null)

    try {
      const membershipList = await org.getMemberships()
      const memberData: Member[] = membershipList.data.map((m: OrganizationMembershipResource) => ({
        id: m.id,
        userId: m.publicUserData?.userId ?? '',
        email: m.publicUserData?.identifier ?? '',
        firstName: m.publicUserData?.firstName ?? null,
        lastName: m.publicUserData?.lastName ?? null,
        imageUrl: m.publicUserData?.imageUrl ?? '',
        role: m.role,
        createdAt: m.createdAt,
      }))
      setMembers(memberData)
    } catch (err) {
      console.error('Failed to fetch members:', err)
      setError('Failed to load team members')
    } finally {
      setIsLoadingMembers(false)
    }
  }, [])

  // Fetch invitations - using ref to avoid dependency on organization object
  const fetchInvitations = useCallback(async () => {
    const org = organizationRef.current
    if (!org) return

    setIsLoadingInvitations(true)

    try {
      const invitationList = await org.getInvitations()
      const invitationData: Invitation[] = invitationList.data
        .filter((inv: OrganizationInvitationResource) => inv.status === 'pending')
        .map((inv: OrganizationInvitationResource) => ({
          id: inv.id,
          emailAddress: inv.emailAddress,
          role: inv.role,
          status: inv.status,
          createdAt: inv.createdAt,
          _resource: inv,
        }))
      setInvitations(invitationData)
    } catch (err) {
      console.error('Failed to fetch invitations:', err)
      // Don't set error for invitations as members are more important
    } finally {
      setIsLoadingInvitations(false)
    }
  }, [])

  // Load data when organization ID changes (not when object reference changes)
  const orgId = organization?.id
  useEffect(() => {
    if (isOrgLoaded && orgId && orgId !== lastFetchedOrgIdRef.current) {
      lastFetchedOrgIdRef.current = orgId
      fetchMembers()
      fetchInvitations()
    }
  }, [isOrgLoaded, orgId, fetchMembers, fetchInvitations])

  // Invite member
  const handleInviteMember = async () => {
    const org = organizationRef.current
    if (!org || !inviteEmail.trim()) return

    setIsInviting(true)
    setError(null)

    try {
      await org.inviteMember({
        emailAddress: inviteEmail.trim(),
        role: inviteRole,
      })

      // Refresh invitations
      await fetchInvitations()

      // Reset and close dialog
      setInviteEmail('')
      setInviteRole('org:member')
      setIsInviteDialogOpen(false)
    } catch (err) {
      console.error('Failed to invite member:', err)
      setError(err instanceof Error ? err.message : 'Failed to send invitation')
    } finally {
      setIsInviting(false)
    }
  }

  // Change member role
  const handleChangeRole = async () => {
    const org = organizationRef.current
    if (!org || !memberToChangeRole) return

    setIsChangingRole(true)
    setError(null)

    try {
      await org.updateMember({
        userId: memberToChangeRole.userId,
        role: newRole,
      })

      // Sync membership change to backend
      await syncMembershipToBackend()

      // Refresh members
      await fetchMembers()

      // Reset state
      setMemberToChangeRole(null)
    } catch (err) {
      console.error('Failed to change role:', err)
      setError(err instanceof Error ? err.message : 'Failed to change member role')
    } finally {
      setIsChangingRole(false)
    }
  }

  // Remove member
  const handleRemoveMember = async () => {
    const org = organizationRef.current
    if (!org || !memberToRemove) return

    setIsRemoving(true)
    setError(null)

    try {
      await org.removeMember(memberToRemove.userId)

      // Refresh members
      await fetchMembers()

      // Reset state
      setMemberToRemove(null)
    } catch (err) {
      console.error('Failed to remove member:', err)
      setError(err instanceof Error ? err.message : 'Failed to remove member')
    } finally {
      setIsRemoving(false)
    }
  }

  // Revoke invitation
  const handleRevokeInvitation = async () => {
    if (!invitationToRevoke?._resource) return

    setIsRevoking(true)
    setError(null)

    try {
      await invitationToRevoke._resource.revoke()

      // Refresh invitations
      await fetchInvitations()

      // Reset state
      setInvitationToRevoke(null)
    } catch (err) {
      console.error('Failed to revoke invitation:', err)
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation')
    } finally {
      setIsRevoking(false)
    }
  }

  // Resend invitation
  const handleResendInvitation = async (invitation: Invitation) => {
    const org = organizationRef.current
    if (!org || !invitation._resource) return

    setError(null)

    try {
      // Revoke and re-invite
      await invitation._resource.revoke()
      await org.inviteMember({
        emailAddress: invitation.emailAddress,
        role: invitation.role as MemberRole,
      })

      // Refresh invitations
      await fetchInvitations()
    } catch (err) {
      console.error('Failed to resend invitation:', err)
      setError(err instanceof Error ? err.message : 'Failed to resend invitation')
    }
  }

  // Sync membership changes to backend
  const syncMembershipToBackend = async () => {
    if (!backendOrgId) return

    try {
      // The syncOrg function in OrgContext handles syncing the current user's membership
      await syncOrg()
    } catch (err) {
      console.error('Failed to sync membership to backend:', err)
      // Don't show error to user as this is a background sync
    }
  }

  // Open role change dialog
  const handleOpenRoleChange = (member: Member) => {
    setMemberToChangeRole(member)
    setNewRole(member.role === 'org:admin' ? 'org:member' : 'org:admin')
  }

  // Get member display name
  const getMemberName = (member: Member) => {
    if (member.firstName || member.lastName) {
      return `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim()
    }
    return member.email
  }

  // Check if member can be modified (can't modify owner or self)
  const canModifyMember = (member: Member) => {
    // Can't modify owners
    if (member.role === 'org:owner' || member.role === 'owner') return false
    // Can't modify self
    if (member.userId === userId) return false
    // Only admins/owners can modify
    return canManageMembers
  }

  if (!isOrgLoaded) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Team</h1>
          <p className="mt-2 text-muted-foreground">
            Manage your team members and roles
          </p>
        </div>
        <MembersTableSkeleton />
      </div>
    )
  }

  if (!organization) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Team</h1>
          <p className="mt-2 text-muted-foreground">
            Manage your team members and roles
          </p>
        </div>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Users className="h-12 w-12 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-medium">No Organization Selected</h3>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Please select an organization to manage team members.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Team</h1>
          <p className="mt-2 text-muted-foreground">
            Manage members and roles for {organization.name}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManageMembers && (
            <Button variant="outline" asChild>
              <Link to="/team/audit-log">
                <FileText className="h-4 w-4" />
                Audit Log
              </Link>
            </Button>
          )}
          {canManageMembers && (
            <Button onClick={() => setIsInviteDialogOpen(true)}>
              <UserPlus className="h-4 w-4" />
              Invite Member
            </Button>
          )}
        </div>
      </div>

      {/* Error display */}
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Tabs for Members and Invitations */}
      <Tabs defaultValue="members">
        <TabsList>
          <TabsTrigger value="members" className="gap-2">
            <Users className="h-4 w-4" />
            Members ({members.length})
          </TabsTrigger>
          <TabsTrigger value="invitations" className="gap-2">
            <Mail className="h-4 w-4" />
            Pending Invitations ({invitations.length})
          </TabsTrigger>
        </TabsList>

        {/* Members Tab */}
        <TabsContent value="members">
          <Card>
            <CardHeader>
              <CardTitle>Team Members</CardTitle>
              <CardDescription>
                All members of {organization.name} and their roles
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingMembers ? (
                <MembersTableSkeleton />
              ) : members.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8">
                  <Users className="h-12 w-12 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-medium">No Members</h3>
                  <p className="mt-2 text-center text-sm text-muted-foreground">
                    Invite team members to get started.
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Joined</TableHead>
                      {canManageMembers && (
                        <TableHead className="text-right">Actions</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {member.imageUrl ? (
                              <img
                                src={member.imageUrl}
                                alt={getMemberName(member)}
                                className="h-8 w-8 rounded-full"
                              />
                            ) : (
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                                <Users className="h-4 w-4 text-muted-foreground" />
                              </div>
                            )}
                            <div>
                              <p className="font-medium">{getMemberName(member)}</p>
                              {member.userId === userId && (
                                <p className="text-xs text-muted-foreground">You</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {member.email}
                        </TableCell>
                        <TableCell>{getRoleBadge(member.role)}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(member.createdAt)}
                        </TableCell>
                        {canManageMembers && (
                          <TableCell className="text-right">
                            {canModifyMember(member) ? (
                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleOpenRoleChange(member)}
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                  Change Role
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setMemberToRemove(member)}
                                  className="text-destructive hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {member.userId === userId ? 'You' : 'Owner'}
                              </span>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Invitations Tab */}
        <TabsContent value="invitations">
          <Card>
            <CardHeader>
              <CardTitle>Pending Invitations</CardTitle>
              <CardDescription>
                Invitations waiting to be accepted
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingInvitations ? (
                <MembersTableSkeleton />
              ) : invitations.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8">
                  <Mail className="h-12 w-12 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-medium">No Pending Invitations</h3>
                  <p className="mt-2 text-center text-sm text-muted-foreground">
                    {canManageMembers
                      ? 'Invite team members to collaborate.'
                      : 'No pending invitations at the moment.'}
                  </p>
                  {canManageMembers && (
                    <Button
                      onClick={() => setIsInviteDialogOpen(true)}
                      className="mt-4"
                    >
                      <UserPlus className="h-4 w-4" />
                      Invite Member
                    </Button>
                  )}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Sent</TableHead>
                      {canManageMembers && (
                        <TableHead className="text-right">Actions</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invitations.map((invitation) => (
                      <TableRow key={invitation.id}>
                        <TableCell className="font-medium">
                          {invitation.emailAddress}
                        </TableCell>
                        <TableCell>{getRoleBadge(invitation.role)}</TableCell>
                        <TableCell>
                          {getInvitationStatusBadge(invitation.status)}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(invitation.createdAt)}
                        </TableCell>
                        {canManageMembers && (
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleResendInvitation(invitation)}
                              >
                                <RefreshCw className="h-4 w-4" />
                                Resend
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setInvitationToRevoke(invitation)}
                                className="text-destructive hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                                Revoke
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Invite Member Dialog */}
      <Dialog open={isInviteDialogOpen} onOpenChange={setIsInviteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite Team Member</DialogTitle>
            <DialogDescription>
              Send an invitation email to add a new member to {organization.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                placeholder="colleague@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && inviteEmail.trim()) {
                    handleInviteMember()
                  }
                }}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="role">Role</Label>
              <Select
                value={inviteRole}
                onValueChange={(value) => setInviteRole(value as MemberRole)}
              >
                <SelectTrigger id="role">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="org:member">
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4" />
                      Member
                    </div>
                  </SelectItem>
                  <SelectItem value="org:admin">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4" />
                      Admin
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {inviteRole === 'org:admin'
                  ? 'Admins can invite members, change roles, and manage settings.'
                  : 'Members can access projects and create runs.'}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsInviteDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleInviteMember}
              disabled={!inviteEmail.trim() || isInviting}
            >
              {isInviting ? 'Sending...' : 'Send Invitation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change Role Dialog */}
      <Dialog
        open={memberToChangeRole !== null}
        onOpenChange={(open) => !open && setMemberToChangeRole(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change Member Role</DialogTitle>
            <DialogDescription>
              Update the role for {memberToChangeRole ? getMemberName(memberToChangeRole) : ''}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="new-role">New Role</Label>
              <Select
                value={newRole}
                onValueChange={(value) => setNewRole(value as MemberRole)}
              >
                <SelectTrigger id="new-role">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="org:member">
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4" />
                      Member
                    </div>
                  </SelectItem>
                  <SelectItem value="org:admin">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4" />
                      Admin
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {newRole === 'org:admin'
                  ? 'Admins can invite members, change roles, and manage settings.'
                  : 'Members can access projects and create runs.'}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setMemberToChangeRole(null)}
            >
              Cancel
            </Button>
            <Button onClick={handleChangeRole} disabled={isChangingRole}>
              {isChangingRole ? 'Updating...' : 'Update Role'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Member Confirmation */}
      <AlertDialog
        open={memberToRemove !== null}
        onOpenChange={(open) => !open && setMemberToRemove(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Remove Team Member?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{' '}
              <strong>{memberToRemove ? getMemberName(memberToRemove) : ''}</strong>{' '}
              from {organization.name}? They will lose access to all projects and
              resources immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRemoving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemoveMember}
              disabled={isRemoving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRemoving ? 'Removing...' : 'Remove Member'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Revoke Invitation Confirmation */}
      <AlertDialog
        open={invitationToRevoke !== null}
        onOpenChange={(open) => !open && setInvitationToRevoke(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke Invitation?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to revoke the invitation for{' '}
              <strong>{invitationToRevoke?.emailAddress}</strong>? They will no
              longer be able to join using this invitation link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRevoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRevokeInvitation}
              disabled={isRevoking}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRevoking ? 'Revoking...' : 'Revoke Invitation'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

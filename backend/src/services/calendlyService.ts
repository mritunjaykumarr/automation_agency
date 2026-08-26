import dotenv from 'dotenv';
dotenv.config();

const CALENDLY_API_TOKEN = process.env.CALENDLY_API_TOKEN;

/**
 * Interface to the Calendly API
 */
export class CalendlyService {
  private static async request(endpoint: string, method: string = 'GET', body?: any) {
    if (!CALENDLY_API_TOKEN) {
      throw new Error('CALENDLY_API_TOKEN is not set in environment variables');
    }

    const fetchOptions: RequestInit = {
      method,
      headers: {
        'Authorization': `Bearer ${CALENDLY_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
    };
    
    if (body) {
      fetchOptions.body = JSON.stringify(body);
    }

    const response = await fetch(`https://api.calendly.com${endpoint}`, fetchOptions);

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Calendly API Error [${response.status}]:`, errorText);
      throw new Error(`Calendly API failed: ${response.statusText}`);
    }

    return response.json();
  }

  /**
   * Gets the authenticated user's details
   */
  public static async getCurrentUser() {
    const data = await this.request('/users/me');
    return data.resource;
  }

  /**
   * Gets event types (booking links) for a user
   */
  public static async getEventTypes(userUri: string) {
    const data = await this.request(`/event_types?user=${userUri}`);
    return data.collection;
  }

  /**
   * Generates a single-use scheduling link
   */
  public static async createSingleUseSchedulingLink(eventTypeId: string) {
    // Note: Calendly API requires creating a single-use link for an event type.
    const body = {
      max_event_count: 1,
      owner: eventTypeId,
      owner_type: 'EventType',
    };
    const data = await this.request('/scheduling_links', 'POST', body);
    return data.resource.booking_url;
  }
}

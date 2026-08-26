import { CalendlyService } from './src/services/calendlyService';

async function run() {
  try {
    console.log('Testing Calendly API Token...');
    const user = await CalendlyService.getCurrentUser();
    console.log('Successfully authenticated as:', user.name, '(', user.email, ')');
    
    console.log('Fetching event types...');
    const eventTypes = await CalendlyService.getEventTypes(user.uri);
    console.log(`Found ${eventTypes.length} event types.`);
    if (eventTypes.length > 0) {
      console.log('First event type URL:', eventTypes[0].scheduling_url);
    }
  } catch (error) {
    console.error('Error during Calendly test:', error);
  }
}

run();
